# JHON for Zig

A JHON parser and serializer for Zig 0.17.1. The `jhon` module exposes `Parser`, which returns a `std.json.Value`.

```zig
const jhon = @import("jhon");

var parser = jhon.Parser{ .allocator = arena.allocator(), .input = input };
const value = try parser.parse();
```

Keep the input and arena alive for as long as you use the value. Some strings borrow the input. `Parser.pos` reports the byte offset reached when parsing fails.

To add the module to a Zig project, declare the package rooted at `zig/` as a dependency and import its `jhon` module. From a checkout of this repository, run `zig build test` inside `zig/` to run unit tests and the [shared conformance corpus](../tests/README.md).

## Serialize

The allocating functions return caller-owned UTF-8. Free each returned slice with the allocator passed in.

```zig
const compact = try jhon.serialize(allocator, value);
defer allocator.free(compact);

const pretty = try jhon.serializePretty(allocator, value, .{ .indent = "\t" });
defer allocator.free(pretty);

try jhon.write(writer, value, .compact);
```

Use `.{ .pretty = .{} }` with `write`, or `.{}` with `serializePretty`, for two-space indentation. An explicit indent may contain spaces and tabs. Both forms preserve object insertion order and emit top-level objects and arrays without their outer delimiters. Empty top-level containers and null emit an empty string.
