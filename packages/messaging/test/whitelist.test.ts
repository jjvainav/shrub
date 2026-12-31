import { isChannelNameMatch, isChannelNamePattern } from "../src/whitelist";

describe("channel whitelist", () => {
    test("verify channel name is a pattern", () => {
        expect(isChannelNamePattern("")).toBe(false);
        expect(isChannelNamePattern("foo")).toBe(false);
        expect(isChannelNamePattern("foo:*")).toBe(true);
        expect(isChannelNamePattern("*")).toBe(true);
    });

    test("verify channel name pattern match", () => {
        expect(isChannelNameMatch("", "foo")).toBe(false);
        expect(isChannelNameMatch("foo", "foo")).toBe(true);
        expect(isChannelNameMatch("foo", "fo*")).toBe(false);
        expect(isChannelNameMatch("*oo", "foo")).toBe(true);
        expect(isChannelNameMatch("f*o", "foo")).toBe(true);
        expect(isChannelNameMatch("f*oo", "foo")).toBe(true);
        expect(isChannelNameMatch("foo*", "foo")).toBe(true);
        expect(isChannelNameMatch("foo:*", "foo")).toBe(false);
        expect(isChannelNameMatch("foo:*", "foo:bar")).toBe(true);
        expect(isChannelNameMatch("foo:*", "foo:bar:1")).toBe(true);
        expect(isChannelNameMatch("foo:*:*", "foo:bar:1")).toBe(true);
        expect(isChannelNameMatch("foo:*:1", "foo:bar:1")).toBe(true);
        expect(isChannelNameMatch("foo:*:1", "foo:bar:*")).toBe(false);
        expect(isChannelNameMatch("foo:*", "foo:*:*")).toBe(true);
        expect(isChannelNameMatch("*", "foo")).toBe(true);
        expect(isChannelNameMatch("f**o", "foo")).toBe(true);
    });

    test("verify the text before the first and after the last wildcard is matched at the start and end", () => {
        expect(isChannelNameMatch("foo:*", "bar:foo:1")).toBe(false);
        expect(isChannelNameMatch("*:foo", "1:foo:bar")).toBe(false);
        expect(isChannelNameMatch("*foo", "foo:foo")).toBe(true);
    });

    test("verify the text around the wildcards is matched in order and without overlapping", () => {
        expect(isChannelNameMatch("*foo*bar*", "a:foo:b:bar:c")).toBe(true);
        expect(isChannelNameMatch("*foo*bar*", "a:bar:b:foo:c")).toBe(false);
        expect(isChannelNameMatch("*foo*bar*", "foo:bar:foo")).toBe(true);
        expect(isChannelNameMatch("*foo*foo*", "foo")).toBe(false);
        expect(isChannelNameMatch("fo*oo", "foo")).toBe(false);
        expect(isChannelNameMatch("*foo*o", "foo")).toBe(false);
    });

    test("verify only the wildcard has a special meaning in a pattern", () => {
        expect(isChannelNameMatch("f.o", "foo")).toBe(false);
        expect(isChannelNameMatch("f.o*", "foo:bar")).toBe(false);
        expect(isChannelNameMatch("[a-z]+*$", "[a-z]+:$")).toBe(true);
    });

    describe.each([
        ["line feed", "\n"],
        ["carriage return", "\r"],
        ["line separator", "\u2028"],
        ["paragraph separator", "\u2029"]
    ])("with a %s", (_, lineBreak) => {
        test("verify a wildcard does not match it", () => {
            expect(isChannelNameMatch("*", `foo${lineBreak}bar`)).toBe(false);
            expect(isChannelNameMatch("foo*", `foo${lineBreak}`)).toBe(false);
            expect(isChannelNameMatch("*bar*", `foo${lineBreak}bar`)).toBe(false);
            expect(isChannelNameMatch("foo*bar", `foo${lineBreak}bar`)).toBe(false);
        });

        test("verify it matches itself in a pattern", () => {
            expect(isChannelNameMatch(`foo${lineBreak}bar`, `foo${lineBreak}bar`)).toBe(true);
            expect(isChannelNameMatch(`foo${lineBreak}*${lineBreak}*${lineBreak}bar`, `foo${lineBreak}1${lineBreak}2${lineBreak}bar`)).toBe(true);
        });
    });

    test("verify matching is fast when a pattern has many wildcards", () => {
        const pattern = "a*".repeat(12) + "b";
        const start = performance.now();

        expect(isChannelNameMatch(pattern, "a".repeat(36))).toBe(false);
        expect(isChannelNameMatch(pattern, "a".repeat(36) + "b")).toBe(true);
        expect(performance.now() - start).toBeLessThan(500);
    });
});