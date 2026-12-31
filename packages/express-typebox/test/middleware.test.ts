import { NextFunction, Request, Response } from "express";
import request from "supertest";
import Type from "typebox";
import { createApp } from "./app";

const Person = Type.Object({ name: Type.String() });

async function tryParsePerson(value: unknown) {
    const app = await createApp();
    let parsed: unknown;

    app.get("/try-parse", (req: Request, res: Response) => {
        parsed = req.context.schema!.tryParse(Person, value);
        if (!res.headersSent) {
            res.status(200).end();
        }
    });

    const result = await request(app).get("/try-parse");
    return { result, parsed };
}

describe("express typebox middleware", () => {
    test("with request that throws parse validation error", async () => {
        const app = await createApp({ shouldFail: true });
        app.use((err: Error, req: Request, res: Response, next: NextFunction) => {
            console.log(err);
            next(err);
        });

        const result = await request(app).get("/test");

        expect(result.status).toBe(400);
        expect(result.body.message).toBe("must have required properties foo");
    });

    test("with tryParse and valid data", async () => {
        const { result, parsed } = await tryParsePerson({ name: "Ada" });

        expect(result.status).toBe(200);
        expect(parsed).toEqual({ name: "Ada" });
    });

    test("with tryParse and invalid data", async () => {
        const { result, parsed } = await tryParsePerson({ name: 1 });

        expect(result.status).toBe(400);
        expect(result.body.message).toContain("must be string");
        expect(parsed).toBeUndefined();
    });
});