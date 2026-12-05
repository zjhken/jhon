const std = @import("std");
const Allocator = std.mem.Allocator;
const Value = std.json.Value;
const Writer = std.Io.Writer;
const Json = std.json.Stringify;

pub const PrettyOptions = struct {
    indent: []const u8 = "  ",
};

pub const Format = union(enum) {
    compact,
    pretty: PrettyOptions,
};

pub const SerializeError = error{ InvalidUtf8, InvalidNumber, InvalidIndent, NestingTooDeep };
pub const WriteError = SerializeError || Writer.Error;

pub fn serialize(allocator: Allocator, value: Value) (SerializeError || Allocator.Error)![]u8 {
    return serializeAlloc(allocator, value, .compact);
}

pub fn serializePretty(allocator: Allocator, value: Value, options: PrettyOptions) (SerializeError || Allocator.Error)![]u8 {
    return serializeAlloc(allocator, value, .{ .pretty = options });
}

fn serializeAlloc(allocator: Allocator, value: Value, format: Format) (SerializeError || Allocator.Error)![]u8 {
    var buffer = Writer.Allocating.init(allocator);
    defer buffer.deinit();
    write(&buffer.writer, value, format) catch |err| switch (err) {
        error.WriteFailed => return error.OutOfMemory,
        else => |e| return e,
    };
    return buffer.toOwnedSlice();
}

pub fn write(writer: *Writer, value: Value, format: Format) WriteError!void {
    const indent = switch (format) {
        .compact => null,
        .pretty => |options| options.indent,
    };
    if (indent) |unit| {
        for (unit) |byte| {
            if (byte != ' ' and byte != '\t') return error.InvalidIndent;
        }
    }
    const serializer = Serializer{ .writer = writer, .indent = indent };
    if (value != .null) try serializer.emit(value, 0, true);
}

const Serializer = struct {
    writer: *Writer,
    indent: ?[]const u8,

    fn separator(s: Serializer, index: usize, depth: usize, wrapped: bool) Writer.Error!void {
        if (s.indent) |unit| {
            if (index != 0 or wrapped) {
                try s.writer.writeByte('\n');
                try s.indentTo(unit, depth);
            }
        } else if (index != 0) {
            try s.writer.writeByte(',');
        }
    }

    fn indentTo(s: Serializer, unit: []const u8, depth: usize) Writer.Error!void {
        for (0..depth) |_| try s.writer.writeAll(unit);
    }

    fn close(s: Serializer, byte: u8, depth: usize, nonempty: bool) Writer.Error!void {
        if (s.indent) |unit| {
            if (nonempty) {
                try s.writer.writeByte('\n');
                try s.indentTo(unit, depth);
            }
        }
        try s.writer.writeByte(byte);
    }

    fn emit(s: Serializer, value: Value, depth: usize, root: bool) WriteError!void {
        switch (value) {
            .null => try s.writer.writeAll("null"),
            .bool => |v| try s.writer.writeAll(if (v) "true" else "false"),
            .integer => |v| try s.writer.print("{d}", .{v}),
            .float => |v| {
                if (!std.math.isFinite(v)) return error.InvalidNumber;
                try s.writer.print("{d}", .{v});
                if (@trunc(v) == v) try s.writer.writeAll(".0");
            },
            .number_string => |v| try s.numberString(v),
            .string => |v| try s.string(v),
            .array => |array| {
                const wrapped = !root;
                if (wrapped and depth >= 128) return error.NestingTooDeep;
                const item_depth = depth + @as(usize, @intFromBool(wrapped));
                if (wrapped) try s.writer.writeByte('[');
                for (array.items, 0..) |item, index| {
                    try s.separator(index, item_depth, wrapped);
                    try s.emit(item, item_depth, false);
                }
                if (wrapped) try s.close(']', depth, array.items.len != 0);
            },
            .object => |object| {
                const wrapped = !root;
                if (wrapped and depth >= 128) return error.NestingTooDeep;
                const item_depth = depth + @as(usize, @intFromBool(wrapped));
                if (wrapped) try s.writer.writeByte('{');
                for (object.keys(), object.values(), 0..) |name, item, index| {
                    try s.separator(index, item_depth, wrapped);
                    try s.key(name);
                    try s.writer.writeAll(if (s.indent != null) " = " else "=");
                    try s.emit(item, item_depth, false);
                }
                if (wrapped) try s.close('}', depth, object.count() != 0);
            },
        }
    }

    fn string(s: Serializer, text: []const u8) WriteError!void {
        if (!std.unicode.utf8ValidateSlice(text)) return error.InvalidUtf8;
        try Json.encodeJsonString(text, .{}, s.writer);
    }

    fn key(s: Serializer, text: []const u8) WriteError!void {
        if (text.len == 0) return s.string(text);
        for (text) |byte| {
            if (byte <= ' ' or std.mem.indexOfScalar(u8, "=,{}[]/\"'#", byte) != null)
                return s.string(text);
        }
        if (!std.unicode.utf8ValidateSlice(text)) return error.InvalidUtf8;
        try s.writer.writeAll(text);
    }

    fn numberString(s: Serializer, text: []const u8) WriteError!void {
        // A JSON value's number_string is a decimal token, never arbitrary output.
        var scanner = std.json.Scanner.initCompleteInput(std.heap.page_allocator, text);
        defer scanner.deinit();
        const first = scanner.next() catch return error.InvalidNumber;
        if (first != .number or first.number.len != text.len) return error.InvalidNumber;
        if ((scanner.next() catch return error.InvalidNumber) != .end_of_document) return error.InvalidNumber;
        try s.writer.writeAll(text);
    }
};

test "stream pretty output with custom indentation and preserve key order" {
    const jhon = @import("jhon.zig");
    var arena = std.heap.ArenaAllocator.init(std.testing.allocator);
    defer arena.deinit();
    var parser = jhon.Parser{
        .allocator = arena.allocator(),
        .input = "z={b=1,a=2},\"a/#\"=[null,[],{}]",
    };
    var buffer: [128]u8 = undefined;
    var writer = Writer.fixed(&buffer);
    try write(&writer, try parser.parse(), .{ .pretty = .{ .indent = "\t" } });
    try std.testing.expectEqualStrings(
        "z = {\n\tb = 1\n\ta = 2\n}\n\"a/#\" = [\n\tnull\n\t[]\n\t{}\n]",
        writer.buffered(),
    );
}

test "preserve finite floats and wide decimal integers" {
    const jhon = @import("jhon.zig");
    var arena = std.heap.ArenaAllocator.init(std.testing.allocator);
    defer arena.deinit();
    const a = arena.allocator();
    var parser = jhon.Parser{ .allocator = a, .input = "n=-00018446744073709551616" };
    try std.testing.expectEqualStrings("n=-18446744073709551616", try serialize(a, try parser.parse()));

    for ([_]f64{ 95.5, -0.0, 1.0, 1.0e300, 5e-324 }) |value| {
        const output = try serialize(a, .{ .float = value });
        var again = jhon.Parser{ .allocator = a, .input = output };
        const result = (try again.parse()).array.items[0];
        try std.testing.expectEqual(@as(u64, @bitCast(value)), @as(u64, @bitCast(result.float)));
    }
}

test "reject invalid data rather than emitting invalid JHON" {
    const a = std.testing.allocator;
    try std.testing.expectError(error.InvalidNumber, serialize(a, .{ .float = std.math.inf(f64) }));
    try std.testing.expectError(error.InvalidNumber, serialize(a, .{ .number_string = "0,1" }));
    try std.testing.expectError(error.InvalidUtf8, serialize(a, .{ .string = "\xff" }));
    try std.testing.expectError(error.InvalidIndent, serializePretty(a, .null, .{ .indent = "." }));
}
