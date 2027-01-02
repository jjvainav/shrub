# Shrub

Shrub is a TypeScript framework for building Node servers and React or Vue apps out of modules. A module is a class that groups one part of an app: the services it provides, the modules it depends on and the settings it accepts. Shrub loads the modules in the right order and gives each class the services it asks for.

Modules and services are written the same way for the server and the browser. Packages in this repository add support for Express, React, Vue, messaging, job queues, logging and tracing, and you install only the ones you need. In the browser you can use `core`, `model`, logging, `tracing`, messaging with `messaging-local`, job queues with `queue-local`, and the React and Vue packages.

## When to use it

Shrub suits an app that is growing into several parts, when you want to:

- keep each part independent, so it can be changed, tested or replaced on its own
- share services between parts through dependency injection
- build several apps from the same set of parts
- structure the server and the browser code the same way

For a small app with a few routes or one page, Express, React or Vue alone is simpler.

Before you choose it, know that shrub:

- builds on Express 4, React 19 and Vue 3
- injects services with TypeScript's `experimentalDecorators`, so that option has to be on
- is still on `0.x` versions

## Get started

This app has one module. It provides a greeting service, and a controller that uses it to answer requests.

Create a project and install the packages:

```bash
mkdir hello && cd hello
npm init -y
npm install @shrub/core @shrub/express
npm install --save-dev typescript @types/express@4
```

Add a `tsconfig.json`:

```json
{
    "compilerOptions": {
        "experimentalDecorators": true,
        "module": "nodenext",
        "outDir": "dist",
        "rootDir": "src",
        "strict": true,
        "target": "es2022"
    },
    "include": ["src"]
}
```

Add `src/server.ts`:

```typescript
import { createService, IModule, IModuleConfigurator, IServiceRegistration, Singleton } from "@shrub/core";
import { controller, ExpressFactory, ExpressModule, Get, IExpressConfiguration, Route } from "@shrub/express";
import { Request, Response } from "express";

interface IGreetingService {
    greet(name: string): string;
}

const IGreetingService = createService<IGreetingService>("greeting-service");

@Singleton
class GreetingService implements IGreetingService {
    greet(name: string): string {
        return `Hello, ${name}!`;
    }
}

@Route("/greetings")
class GreetingController {
    constructor(@IGreetingService private readonly greetings: IGreetingService) {
    }

    @Get("/:name")
    get(req: Request, res: Response): void {
        res.json({ message: this.greetings.greet(req.params.name) });
    }
}

class GreetingModule implements IModule {
    readonly name = "greeting";
    readonly dependencies = [ExpressModule];

    configureServices(registration: IServiceRegistration): void {
        registration.register(IGreetingService, GreetingService);
    }

    configure({ config }: IModuleConfigurator): void {
        config.get(IExpressConfiguration).use(controller(GreetingController));
    }
}

async function start(): Promise<void> {
    const app = await ExpressFactory.useModules([GreetingModule]).create();
    app.listen(3000, () => console.log("Listening on http://localhost:3000"));
}

start();
```

Build and start it:

```bash
npx tsc
node dist/server.js
```

Open http://localhost:3000/greetings/Ada, and it answers `{"message":"Hello, Ada!"}`.

## Where to go next

- **[The core guide](packages/core/README.md)** explains modules, services, configuration and settings. Everything else builds on these.
- **The package guides** show the packages most apps start with: [express](packages/express/README.md), [react](packages/react/README.md), [vue](packages/vue/README.md), [messaging](packages/messaging/README.md) and [queue](packages/queue/README.md).

## Packages

### Core

| Package | What it does |
| --- | --- |
| [core](packages/core) | Defines and loads modules, and injects services |
| [model](packages/model) | Shares model objects by name, and restores their state in the browser after server rendering |

### Web servers

| Package | What it does |
| --- | --- |
| [http](packages/http) | Provides the Node HTTP server that other modules share |
| [express](packages/express) | Runs an Express app made of modules, with controllers that use services |
| [express-cookies](packages/express-cookies) | Reads and writes cookies |
| [express-gateway](packages/express-gateway) | Gives controllers clients for calling an API in the same process or on another server |
| [express-http-errors](packages/express-http-errors) | Turns errors from `http-errors` into JSON responses |
| [express-identity](packages/express-identity) | Authenticates users, and authorizes their requests |
| [express-session](packages/express-session) | Keeps session data in a cookie |
| [express-typebox](packages/express-typebox) | Turns TypeBox validation errors into 400 responses |
| [express-yup](packages/express-yup) | Turns Yup validation errors into 400 responses |
| [express-zod](packages/express-zod) | Turns Zod validation errors into 400 responses |
| [socket.io](packages/socket.io) | Runs a Socket.IO server on the shared HTTP server |

### React

| Package | What it does |
| --- | --- |
| [react](packages/react) | Runs a React app made of modules, with components that use services |
| [react-router](packages/react-router) | Lets each module add its own pages to a React app |

### Vue

| Package | What it does |
| --- | --- |
| [vue](packages/vue) | Runs a Vue 3 app made of modules, with components that use services |
| [vue-i18n](packages/vue-i18n) | Translates a Vue 3 app, and loads each language when it is needed |
| [vue-router](packages/vue-router) | Lets each module add its own routes to a Vue 3 app |

### Messaging

| Package | What it does |
| --- | --- |
| [messaging](packages/messaging) | Sends and receives messages on named channels, whatever carries them |
| [messaging-events](packages/messaging-events) | Publishes events, and routes each one to its handlers by type |
| [messaging-local](packages/messaging-local) | Carries messages inside one process |
| [express-event-stream](packages/express-event-stream) | Carries messages to other servers and browsers with server-sent events |

### Queues

| Package | What it does |
| --- | --- |
| [queue](packages/queue) | Adds jobs to queues and processes them, whatever runs the queue |
| [queue-bullmq](packages/queue-bullmq) | Runs queues on Redis with BullMQ |
| [queue-local](packages/queue-local) | Runs queues in memory, inside one process |

### Logging and tracing

| Package | What it does |
| --- | --- |
| [logging](packages/logging) | Writes logs to the writers an app chooses |
| [logging-console](packages/logging-console) | Writes logs to the console |
| [tracing](packages/tracing) | Records the work done for a request, and links it across servers |
| [tracing-console](packages/tracing-console) | Writes traces to the console |
| [express-tracing](packages/express-tracing) | Traces Express requests |
| [request-client-logging](packages/request-client-logging) | Logs requests made with `@sprig/request-client` |
| [request-client-tracing](packages/request-client-tracing) | Passes the current trace along with requests made with `@sprig/request-client` |

## Build and test the repository

You need a current release of Node.js 22, 24 or 26, and Redis on `localhost:6379` for the `queue-bullmq` tests. You also need Yarn, from `npm install --global yarn`. In this repository, it runs the Yarn 4 that shrub comes with.

```bash
yarn install
```

```bash
yarn build
```

```bash
yarn build:esm
```

```bash
yarn test
```

```bash
yarn test:integration
```

```bash
yarn check:oldest-node
```

Build before testing, since the packages use each other's built code.

`check:oldest-node` installs each package that has `engines` in its `package.json`, as it would be published, on the oldest Node.js version named there, and loads it. It and `test:integration` download older versions of Node.js from nodejs.org, and need Linux or macOS with `curl` and `tar`.

To test one package, run its own script:

```bash
yarn workspace @shrub/core test
```

The [website](website) is built with the packages, and its README says how to run it.

### Add or update a package

Where a package goes, and how its version is written, depends on who needs it:

| A package from outside shrub | Where it goes | Its version |
| --- | --- | --- |
| An app gets it with shrub, such as Express | `dependencies` | A range, such as `^4.18.2`, so the app can take a fix without a release of shrub |
| shrub has to recognize what an app made with it, such as a Vue component or a Zod error | `peerDependencies`, and `devDependencies` too | A range with the major versions the tests cover, and an exact version to build and test with |
| Only the build and the tests use it, such as Jest | `devDependencies` | An exact version |

shrub's own packages name each other's exact version, because they are released together. The website names only exact versions, because no app installs it.

`yarn constraints` names each `package.json` that doesn't follow this.

`yarn install` gives everyone the versions in `yarn.lock`, and stops with an error instead of changing that file. To update a package everywhere shrub uses it, name the version as the table asks for:

```bash
yarn up 'express@^4.22.0'
```

```bash
yarn up typescript@5.9.3
```

That writes the same version everywhere. For a package in two rows of the table, such as `@sprig/event-emitter`, put the exact version back by hand where `yarn constraints` asks for it.

To add a package to `@shrub/core`:

```bash
yarn workspace @shrub/core add 'url-join@^4.0.1'
```

Add `--dev` for a package that only the build and the tests use. For one whose objects shrub has to recognize, run it once with `--peer` and once with `--dev`.

Name the version, because without it you get the newest one, which can be a new major version. For a range, you get the newest version in it. Yarn refuses a version that has been on npm for less than a day, unless it comes from `@sprig`. A harmful one is often found by then.

For an urgent fix, skip that wait for the one command:

```bash
yarn up --no-time-gate 'express@^4.22.0'
```

After you add a package folder, or change a version in a `package.json` by hand, bring `yarn.lock` up to date:

```bash
yarn install --no-immutable
```

## License

[MIT](LICENSE)
