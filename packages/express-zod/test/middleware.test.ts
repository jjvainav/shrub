import { NextFunction, Request, Response } from "express";
import request from "supertest";
import * as zod from "zod";
import { createApp } from "./app";

// Zod 3 and Zod 4 word this problem differently
const missingFooMessage = /^foo - (Required|Invalid input: expected string, received undefined)$/;

describe("express zod middleware", () => {
    test("with request that throws zod validation error", async () => {
        const app = await createApp({ shouldFail: true });
        app.use((err: Error, req: Request, res: Response, next: NextFunction) => {
            console.log(err);
            next(err);
        });

        const result = await request(app).get("/test");

        expect(result.status).toBe(400);
        expect(result.body.message).toMatch(missingFooMessage);
    });

    test("with an error from another copy of zod, as an app that uses import has", async () => {
        let otherZod!: typeof zod;
        jest.isolateModules(() => otherZod = require("zod"));
        expect(otherZod.ZodError).not.toBe(zod.ZodError);

        const app = await createApp({ shouldFail: true, schema: otherZod.object({ foo: otherZod.string() }) });
        const result = await request(app).get("/test");

        expect(result.status).toBe(400);
        expect(result.body.message).toMatch(missingFooMessage);
    });
});