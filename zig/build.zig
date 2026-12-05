const std = @import("std");

pub fn build(b: *std.Build) void {
    const target = b.standardTargetOptions(.{});
    const optimize = b.standardOptimizeOption(.{});
    const module = b.addModule("jhon", .{
        .root_source_file = b.path("src/jhon.zig"),
        .target = target,
        .optimize = optimize,
    });
    const unit = b.addTest(.{ .root_module = module });
    const shared = b.addTest(.{ .root_module = b.createModule(.{
        .root_source_file = b.path("tests/shared.zig"),
        .target = target,
        .optimize = optimize,
        .imports = &.{.{ .name = "jhon", .module = module }},
    }) });
    const step = b.step("test", "Run Zig unit tests and shared JHON cases");
    step.dependOn(&b.addRunArtifact(unit).step);
    const run_shared = b.addRunArtifact(shared);
    run_shared.setCwd(b.path("."));
    step.dependOn(&run_shared.step);
}
