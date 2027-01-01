import { IModule, IModuleConfigurator } from "@shrub/core";
import { ExpressModule, IExpressConfiguration } from "@shrub/express";
import { NextFunction, Request, Response } from "express";
import type { ZodError } from "zod";

/** Goes by the name instead of instanceof, because the app's error can come from a copy of Zod that isn't the one this package finds. */
function isZodError(err: Error): err is ZodError {
    return err.name === "ZodError";
}

export class ExpressZodModule implements IModule {
    readonly name = "express-zod";
    readonly dependencies = [ExpressModule];

    async configure({ config, next }: IModuleConfigurator): Promise<void> {
        await next();
        config.get(IExpressConfiguration).use((err: Error, req: Request, res: Response, next: NextFunction) => {
            if (isZodError(err)) {
                res.status(400).json({ message: err.issues.map(issue => `${issue.path.join("/")} - ${issue.message}`).join("/n") });
            }
            else {
                next(err);
            }
        });
    } 
}