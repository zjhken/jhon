const std = @import("std");
const jhon = @import("jhon");
const Value = std.json.Value;

const Case = struct {
    id: []const u8,
    input: []const u8,
    value: Value = .null,
    @"error": bool = false,
    compact: ?[]const u8 = null,
    pretty: ?[]const u8 = null,
};

test "shared parse corpus" {
    const io = std.testing.io;
    const allocator = std.testing.allocator;
    const bytes = try std.Io.Dir.cwd().readFileAlloc(io, "../tests/parse.json", allocator, .limited(1024 * 1024));
    defer allocator.free(bytes);
    const corpus = try std.json.parseFromSlice([]const Case, allocator, bytes, .{ .allocate = .alloc_if_needed });
    defer corpus.deinit();
    try std.testing.expect(corpus.value.len > 0);
    for (corpus.value) |item| {
        var arena = std.heap.ArenaAllocator.init(allocator);
        defer arena.deinit();
        var parser = jhon.Parser{ .allocator = arena.allocator(), .input = item.input };
        if (parser.parse()) |actual| {
            if (!item.@"error" and equal(item.value, actual)) {
                const a = arena.allocator();
                const compact = try jhon.serialize(a, actual);
                const pretty = try jhon.serializePretty(a, actual, .{});
                if (item.compact) |expected| try std.testing.expectEqualStrings(expected, compact);
                if (item.pretty) |expected| try std.testing.expectEqualStrings(expected, pretty);
                for ([_][]const u8{ compact, pretty }) |output| {
                    var round_trip = jhon.Parser{ .allocator = a, .input = output };
                    if (!equal(actual, try round_trip.parse())) {
                        std.debug.print("{s}: value changed after serializing to {s}\n", .{ item.id, output });
                        return error.SharedCaseFailed;
                    }
                }
                continue;
            }
            std.debug.print("{s}: unexpected result for {s}\n", .{ item.id, item.input });
        } else |err| {
            if (item.@"error") continue;
            std.debug.print("{s}: {s} for {s}\n", .{ item.id, @errorName(err), item.input });
        }
        return error.SharedCaseFailed;
    }
}

fn number(value: Value) ?f64 {
    return switch (value) {
        .integer => @floatFromInt(value.integer),
        .float => value.float,
        .number_string => std.fmt.parseFloat(f64, value.number_string) catch null,
        else => null,
    };
}

fn equal(expected: Value, actual: Value) bool {
    if (number(expected)) |left| return if (number(actual)) |right| left == right else false;
    if (std.meta.activeTag(expected) != std.meta.activeTag(actual)) return false;
    switch (expected) {
        .null => return true,
        .bool => |v| return v == actual.bool,
        .string => |v| return std.mem.eql(u8, v, actual.string),
        .array => |v| {
            if (v.items.len != actual.array.items.len) return false;
            for (v.items, actual.array.items) |left, right| {
                if (!equal(left, right)) return false;
            }
            return true;
        },
        .object => |v| {
            if (v.count() != actual.object.count()) return false;
            for (v.keys(), v.values()) |key, left| {
                if (!equal(left, actual.object.get(key) orelse return false)) return false;
            }
            return true;
        },
        else => unreachable,
    }
}
