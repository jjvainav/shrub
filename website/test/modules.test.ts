import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { exampleModules, repositoryUrl } from "../src/home/modules";

test.each(exampleModules.map(({ name, sourceUrl }) => [name, sourceUrl]))("the source link of %s leads to a file", (_, sourceUrl) => {
    const path = sourceUrl.replace(`${repositoryUrl}/blob/master/`, "");

    expect(existsSync(resolve(__dirname, "../..", path))).toBe(true);
});
