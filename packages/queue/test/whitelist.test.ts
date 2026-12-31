import { isQueueNameMatch, isQueueNamePattern } from "../src/whitelist";

describe("queue adapter whitelist", () => {
    test("verify queue name is a pattern", () => {
        expect(isQueueNamePattern("")).toBe(false);
        expect(isQueueNamePattern("foo")).toBe(false);
        expect(isQueueNamePattern("foo:*")).toBe(true);
        expect(isQueueNamePattern("*")).toBe(true);
    });

    test("verify queue name pattern match", () => {
        expect(isQueueNameMatch("", "foo")).toBe(false);
        expect(isQueueNameMatch("foo", "foo")).toBe(true);
        expect(isQueueNameMatch("foo", "fo*")).toBe(false);
        expect(isQueueNameMatch("*oo", "foo")).toBe(true);
        expect(isQueueNameMatch("f*o", "foo")).toBe(true);
        expect(isQueueNameMatch("f*oo", "foo")).toBe(true);
        expect(isQueueNameMatch("foo*", "foo")).toBe(true);
        expect(isQueueNameMatch("foo:*", "foo")).toBe(false);
        expect(isQueueNameMatch("foo:*", "foo:bar")).toBe(true);
        expect(isQueueNameMatch("foo:*", "foo:bar:1")).toBe(true);
        expect(isQueueNameMatch("foo:*:*", "foo:bar:1")).toBe(true);
        expect(isQueueNameMatch("foo:*:1", "foo:bar:1")).toBe(true);
        expect(isQueueNameMatch("foo:*:1", "foo:bar:*")).toBe(false);
        expect(isQueueNameMatch("foo:*", "foo:*:*")).toBe(true);
        expect(isQueueNameMatch("*", "foo")).toBe(true);
        expect(isQueueNameMatch("f**o", "foo")).toBe(true);
    });

    test("verify the text before the first and after the last wildcard is matched at the start and end", () => {
        expect(isQueueNameMatch("foo:*", "bar:foo:1")).toBe(false);
        expect(isQueueNameMatch("*:foo", "1:foo:bar")).toBe(false);
        expect(isQueueNameMatch("*foo", "foo:foo")).toBe(true);
    });

    test("verify the text around the wildcards is matched in order and without overlapping", () => {
        expect(isQueueNameMatch("*foo*bar*", "a:foo:b:bar:c")).toBe(true);
        expect(isQueueNameMatch("*foo*bar*", "a:bar:b:foo:c")).toBe(false);
        expect(isQueueNameMatch("*foo*bar*", "foo:bar:foo")).toBe(true);
        expect(isQueueNameMatch("*foo*foo*", "foo")).toBe(false);
        expect(isQueueNameMatch("fo*oo", "foo")).toBe(false);
        expect(isQueueNameMatch("*foo*o", "foo")).toBe(false);
    });

    test("verify only the wildcard has a special meaning in a pattern", () => {
        expect(isQueueNameMatch("f.o", "foo")).toBe(false);
        expect(isQueueNameMatch("f.o*", "foo:bar")).toBe(false);
        expect(isQueueNameMatch("[a-z]+*$", "[a-z]+:$")).toBe(true);
    });

    describe.each([
        ["line feed", "\n"],
        ["carriage return", "\r"],
        ["line separator", "\u2028"],
        ["paragraph separator", "\u2029"]
    ])("with a %s", (_, lineBreak) => {
        test("verify a wildcard does not match it", () => {
            expect(isQueueNameMatch("*", `foo${lineBreak}bar`)).toBe(false);
            expect(isQueueNameMatch("foo*", `foo${lineBreak}`)).toBe(false);
            expect(isQueueNameMatch("*bar*", `foo${lineBreak}bar`)).toBe(false);
            expect(isQueueNameMatch("foo*bar", `foo${lineBreak}bar`)).toBe(false);
        });

        test("verify it matches itself in a pattern", () => {
            expect(isQueueNameMatch(`foo${lineBreak}bar`, `foo${lineBreak}bar`)).toBe(true);
            expect(isQueueNameMatch(`foo${lineBreak}*${lineBreak}*${lineBreak}bar`, `foo${lineBreak}1${lineBreak}2${lineBreak}bar`)).toBe(true);
        });
    });

    test("verify matching is fast when a pattern has many wildcards", () => {
        const pattern = "a*".repeat(12) + "b";
        const start = performance.now();

        expect(isQueueNameMatch(pattern, "a".repeat(36))).toBe(false);
        expect(isQueueNameMatch(pattern, "a".repeat(36) + "b")).toBe(true);
        expect(performance.now() - start).toBeLessThan(500);
    });
});