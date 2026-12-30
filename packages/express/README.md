# @shrub/express

Runs an [Express](https://expressjs.com) 4 app made of [shrub](https://github.com/jjvainav/shrub) modules. Each module adds its own middleware and routes, and controllers get the services they need through their constructor.

Use it when a server is growing into several parts that share services. If you are new to shrub, start with [the first app](https://github.com/jjvainav/shrub#get-started) and [the core guide](https://github.com/jjvainav/shrub/blob/master/packages/core/README.md).

```bash
npm install @shrub/core @shrub/express express@4.18.2
npm install --save-dev @types/express@4
```

Turn on `experimentalDecorators` in your `tsconfig.json`.

## Add routes from a module

A controller is a class with a `@Route`, and a method for each request it handles. The module adds it to the app from `configure`.

```typescript
import { createService, IModule, IModuleConfigurator, IServiceRegistration, Singleton } from "@shrub/core";
import { controller, ExpressFactory, ExpressModule, Get, IExpressConfiguration, Post, Route } from "@shrub/express";
import express, { Request, Response } from "express";

const INoteService = createService<INoteService>("note-service");
interface INoteService {
    add(text: string): void;
    getAll(): string[];
}

@Singleton
class NoteService implements INoteService {
    private readonly notes: string[] = [];

    add(text: string): void {
        this.notes.push(text);
    }

    getAll(): string[] {
        return this.notes;
    }
}

@Route("/notes")
class NoteController {
    constructor(@INoteService private readonly notes: INoteService) {
    }

    @Get()
    getNotes(req: Request, res: Response): void {
        res.json(this.notes.getAll());
    }

    @Post("/", express.json())
    addNote(req: Request, res: Response): void {
        this.notes.add(req.body.text);
        res.sendStatus(201);
    }
}

class NoteModule implements IModule {
    readonly name = "note";
    readonly dependencies = [ExpressModule];

    configureServices(registration: IServiceRegistration): void {
        registration.register(INoteService, NoteService);
    }

    configure({ config }: IModuleConfigurator): void {
        const app = config.get(IExpressConfiguration);
        app.use(controller(NoteController));
    }
}

ExpressFactory.useModules([NoteModule]).create().then(app => app.listen(3000));
```

- `@Get`, `@Post`, `@Put`, `@Patch` and `@Delete` take a path and any middleware for that route, and `@Route` takes the same for the whole controller.
- A controller is created for each request. When a method throws or its promise rejects, the error goes to Express's error handling.
- `IExpressConfiguration` is the Express app, so a module can use anything Express offers.

## Use services in middleware

Every request has its own scope, so a service registered as `@Scoped` is created once per request. Get services from `req.services`:

```typescript
import { createService, IModule, IModuleConfigurator, IServiceRegistration, Scoped } from "@shrub/core";
import { ExpressModule, IExpressConfiguration } from "@shrub/express";

const IRequestTimer = createService<IRequestTimer>("request-timer");
interface IRequestTimer {
    getElapsed(): number;
}

@Scoped
class RequestTimer implements IRequestTimer {
    private readonly start = Date.now();

    getElapsed(): number {
        return Date.now() - this.start;
    }
}

export class RequestTimerModule implements IModule {
    readonly name = "request-timer";
    readonly dependencies = [ExpressModule];

    configureServices(registration: IServiceRegistration): void {
        registration.register(IRequestTimer, RequestTimer);
    }

    configure({ config }: IModuleConfigurator): void {
        config.get(IExpressConfiguration).use((req, res, next) => {
            const timer = req.services.get(IRequestTimer);
            res.on("finish", () => console.log(`${req.method} ${req.originalUrl} took ${timer.getElapsed()}ms`));
            next();
        });
    }
}
```

Middleware runs in the order modules are configured, and a module is configured after the ones it depends on. Here, `RequestTimerModule` has to come before `NoteModule` to time its requests.

## Stop the app

`ExpressFactory` returns the Express app with a `dispose` method. It stops taking new connections, closes any still open after a second, and then disposes the modules. A request that finishes within that second gets its response.

```typescript
import { ExpressFactory } from "@shrub/express";

async function start(): Promise<void> {
    const app = await ExpressFactory.create();
    app.listen(3000);

    process.on("SIGTERM", () => app.dispose());
}

start();
```

## Related packages

[The package list](https://github.com/jjvainav/shrub#packages) has modules for cookies, sessions, authentication, tracing and validation errors in an Express app. [The hello example](https://github.com/jjvainav/shrub/tree/master/examples/01-hello) shows how a small app is laid out.
