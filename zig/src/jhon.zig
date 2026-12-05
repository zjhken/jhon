// JHON 2.1 parser and serializer. The caller owns the arena used by the returned value.
const std = @import("std");
const Value = std.json.Value;
const serializer = @import("serializer.zig");

pub const PrettyOptions = serializer.PrettyOptions;
pub const Format = serializer.Format;
pub const SerializeError = serializer.SerializeError;
pub const WriteError = serializer.WriteError;
pub const serialize = serializer.serialize;
pub const serializePretty = serializer.serializePretty;
pub const write = serializer.write;

pub const Parser = struct {
    allocator: std.mem.Allocator,
    input: []const u8,
    pos: usize = 0,

    pub fn parse(p: *Parser) !Value {
        if (!std.unicode.utf8ValidateSlice(p.input)) return error.InvalidUtf8;
        _ = try p.space();
        if (p.peek() == null) return .null;
        const start = p.pos;
        const object = blk: {
            _ = p.key() catch break :blk false;
            _ = try p.space();
            break :blk p.peek() == '=';
        };
        p.pos = start;
        return p.container(object, null, 0);
    }

    fn peek(p: *Parser) ?u8 {
        return if (p.pos < p.input.len) p.input[p.pos] else null;
    }

    fn take(p: *Parser, byte: u8) bool {
        if (p.peek() != byte) return false;
        p.pos += 1;
        return true;
    }

    fn space(p: *Parser) !bool {
        var newline = false;
        while (p.peek()) |byte| {
            switch (byte) {
                ' ', '\t', '\r', '\n' => {
                    newline = newline or byte == '\n';
                    p.pos += 1;
                },
                '/' => {
                    const tail = p.input[p.pos..];
                    if (std.mem.startsWith(u8, tail, "//")) {
                        p.pos += std.mem.indexOfScalar(u8, tail, '\n') orelse tail.len;
                    } else if (std.mem.startsWith(u8, tail, "/*")) {
                        const end = std.mem.indexOf(u8, tail[2..], "*/") orelse return error.UnterminatedComment;
                        newline = newline or std.mem.indexOfScalar(u8, tail[2..][0..end], '\n') != null;
                        p.pos += end + 4;
                    } else break;
                },
                else => break,
            }
        }
        return newline;
    }

    fn container(p: *Parser, object: bool, end: ?u8, depth: usize) anyerror!Value {
        if (depth > 128) return error.NestingTooDeep;
        var map: std.json.ObjectMap = .{};
        var list: std.array_list.Managed(Value) = .init(p.allocator);
        _ = try p.space();
        while (p.peek() != end) {
            if (p.peek() == null) return error.MissingClosingDelimiter;
            if (object) {
                const name = try p.key();
                _ = try p.space();
                if (!p.take('=')) return error.ExpectedEquals;
                _ = try p.space();
                if (map.contains(name)) return error.DuplicateKey;
                try map.put(p.allocator, name, try p.value(depth));
            } else {
                try list.append(try p.value(depth));
            }
            const newline = try p.space();
            if (p.peek() == end) break;
            if (p.take(',')) {
                _ = try p.space();
            } else if (!newline) return error.ExpectedSeparator;
        }
        if (end != null) p.pos += 1;
        return if (object) .{ .object = map } else .{ .array = list };
    }

    fn rawPrefix(p: *Parser) ?usize {
        if (p.peek() != 'r' and p.peek() != 'R') return null;
        var offset = p.pos + 1;
        while (offset < p.input.len and p.input[offset] == '#') : (offset += 1) {}
        return if (offset < p.input.len and p.input[offset] == '"') offset else null;
    }

    fn token(p: *Parser) []const u8 {
        const start = p.pos;
        while (p.peek()) |byte| {
            if (std.mem.indexOfScalar(u8, " \t\r\n=,{}[]/\"'#", byte) != null) break;
            p.pos += 1;
        }
        return p.input[start..p.pos];
    }

    fn key(p: *Parser) ![]const u8 {
        if (try p.string()) |name| return name;
        const name = p.token();
        if (name.len == 0) return error.ExpectedKey;
        return name;
    }

    fn string(p: *Parser) !?[]const u8 {
        if (p.rawPrefix()) |quote| {
            const hashes = p.input[p.pos + 1 .. quote];
            const start = quote + 1;
            p.pos = start;
            while (std.mem.indexOfScalarPos(u8, p.input, p.pos, '"')) |end| {
                p.pos = end + 1;
                if (std.mem.startsWith(u8, p.input[p.pos..], hashes)) {
                    p.pos += hashes.len;
                    return p.input[start..end];
                }
            }
            return error.UnterminatedString;
        }
        const quote = p.peek() orelse return null;
        if (quote != '"' and quote != '\'') return null;
        p.pos += 1;
        var bytes: std.ArrayList(u8) = .empty;
        try bytes.append(p.allocator, '"');
        while (p.peek()) |byte| {
            p.pos += 1;
            if (byte == quote) {
                try bytes.append(p.allocator, '"');
                return try std.json.parseFromSliceLeaky([]const u8, p.allocator, bytes.items, .{});
            }
            if (byte < 0x20) return error.ControlCharacter;
            if (byte == '\\') {
                const escaped = p.peek() orelse return error.UnterminatedString;
                p.pos += 1;
                switch (escaped) {
                    '\'' => try bytes.append(p.allocator, '\''),
                    'x' => {
                        try bytes.appendSlice(p.allocator, "\\u00");
                        for (0..2) |_| {
                            const digit = p.peek() orelse return error.InvalidEscape;
                            if (!std.ascii.isHex(digit)) return error.InvalidEscape;
                            try bytes.append(p.allocator, digit);
                            p.pos += 1;
                        }
                    },
                    'n', 't', 'r', 'b', 'f', '"', '\\', '/', 'u' => try bytes.appendSlice(p.allocator, &.{ '\\', escaped }),
                    else => return error.InvalidEscape,
                }
            } else {
                if (byte == '"') try bytes.append(p.allocator, '\\');
                try bytes.append(p.allocator, byte);
            }
        }
        return error.UnterminatedString;
    }

    fn value(p: *Parser, depth: usize) !Value {
        if (p.take('{')) return p.container(true, '}', depth + 1);
        if (p.take('[')) return p.container(false, ']', depth + 1);
        if (try p.string()) |s| return .{ .string = s };
        const word = p.token();
        if (std.mem.eql(u8, word, "true")) return .{ .bool = true };
        if (std.mem.eql(u8, word, "false")) return .{ .bool = false };
        if (std.mem.eql(u8, word, "null")) return .null;
        return p.number(word);
    }

    fn digits(word: []const u8, pos: *usize, base: u8) !void {
        const start = pos.*;
        while (pos.* < word.len) {
            if (std.fmt.charToDigit(word[pos.*], base)) |_| {
                pos.* += 1;
            } else |_| {
                if (word[pos.*] != '_') break;
                if (pos.* == start or pos.* + 1 == word.len) return error.InvalidNumber;
                _ = std.fmt.charToDigit(word[pos.* + 1], base) catch return error.InvalidNumber;
                pos.* += 1;
            }
        }
        if (pos.* == start) return error.InvalidNumber;
    }

    fn number(p: *Parser, word: []const u8) !Value {
        if (word.len == 0) return error.ExpectedValue;
        const negative = word[0] == '-';
        var pos: usize = @intFromBool(negative);
        var base: u8 = 10;
        if (word.len >= pos + 2 and word[pos] == '0') {
            base = switch (word[pos + 1]) {
                'x' => 16,
                'o' => 8,
                'b' => 2,
                else => 10,
            };
            if (base != 10) pos += 2;
        }
        const start = pos;
        try digits(word, &pos, base);
        var float = false;
        if (base == 10) {
            if (pos < word.len and word[pos] == '.') {
                float = true;
                pos += 1;
                try digits(word, &pos, 10);
            }
            if (pos < word.len and (word[pos] == 'e' or word[pos] == 'E')) {
                float = true;
                pos += 1;
                if (pos < word.len and (word[pos] == '+' or word[pos] == '-')) pos += 1;
                try digits(word, &pos, 10);
            }
        }
        if (pos != word.len) return error.InvalidNumber;
        if (float) {
            const normalized = try std.mem.replaceOwned(u8, p.allocator, word, "_", "");
            const result = try std.fmt.parseFloat(f64, normalized);
            if (!std.math.isFinite(result)) return error.InvalidNumber;
            return .{ .float = result };
        }
        if (base == 10) {
            if (std.fmt.parseInt(i64, word, 10)) |parsed| return .{ .integer = parsed } else |_| {}
            const normalized = try std.mem.replaceOwned(u8, p.allocator, word, "_", "");
            // JSON number tokens cannot have leading zeroes.
            const prefix: usize = @intFromBool(negative);
            var first = prefix;
            while (first + 1 < normalized.len and normalized[first] == '0') : (first += 1) {}
            if (first != prefix) {
                if (negative) normalized[first - 1] = '-';
                return .{ .number_string = normalized[first - prefix ..] };
            }
            return .{ .number_string = normalized };
        }
        const magnitude = try std.fmt.parseInt(u128, word[start..], base);
        if (magnitude <= std.math.maxInt(i64)) {
            const signed: i64 = @intCast(magnitude);
            return .{ .integer = if (negative) -signed else signed };
        }
        return .{ .number_string = try std.fmt.allocPrint(p.allocator, "{s}{d}", .{ if (negative) "-" else "", magnitude }) };
    }
};

test "nested configuration, comments, raw strings and numeric forms" {
    var arena = std.heap.ArenaAllocator.init(std.testing.allocator);
    defer arena.deinit();
    var p = Parser{ .allocator = arena.allocator(), .input =
        \\/* config */ rules = [
        \\  {path_regex=r#"^media/.*\.mkv$"#, min_bytes=0x400_000}
        \\  {extensions=['mkv', "m\x70\u0034",], max_bytes=1_000,}
        \\]
    };
    const root = try p.parse();
    const rules = root.object.get("rules").?.array.items;
    try std.testing.expectEqualStrings("^media/.*\\.mkv$", rules[0].object.get("path_regex").?.string);
    try std.testing.expectEqual(@as(i64, 4194304), rules[0].object.get("min_bytes").?.integer);
    try std.testing.expectEqualStrings("mp4", rules[1].object.get("extensions").?.array.items[1].string);
}

test "invalid separators, duplicate keys, malformed escapes and mixed documents" {
    var arena = std.heap.ArenaAllocator.init(std.testing.allocator);
    defer arena.deinit();
    for ([_][]const u8{ "a=1 b=2", "a=1\na=2", "a=1__0", "a=1\n2", "1\na=2", "a='\\q'", "a='\\xA'" }) |input| {
        var p = Parser{ .allocator = arena.allocator(), .input = input };
        if (p.parse()) |_| return error.ExpectedParseFailure else |_| {}
    }
}

test {
    _ = serializer;
}
