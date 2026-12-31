# Shrub

Shrub is a TypeScript framework for building Node servers and Vue apps out of modules. A module is a class that groups one part of an app: the services it provides, the modules it depends on and the settings it accepts. Shrub loads the modules in the right order and gives each class the services it asks for.

Modules and services are written the same way for the server and the browser. Packages in this repository add support for Express, Vue, messaging, job queues, logging and tracing, and you install only the ones you need. In the browser you can use `core`, `model`, logging, `tracing`, messaging with `messaging-local`, job queues with `queue-local`, and the Vue packages other than `vue-server`.

## When to use it

Shrub suits an app that is growing into several parts, when you want to:

- keep each part independent, so it can be changed, tested or replaced on its own
- share services between parts through dependency injection
- build several apps from the same set of parts
- structure the server and the browser code the same way

For a small app with a few routes or one page, Express or Vue alone is simpler.

Before you choose it, know that shrub:

- builds on Express 4, and on Vue 3.3 or Vue 2.7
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
- **The package guides** show the packages most apps start with: [express](packages/express/README.md), [vue-3](packages/vue-3/README.md), [messaging](packages/messaging/README.md) and [queue](packages/queue/README.md).
- **The examples** show how the pieces fit together in larger apps.

| Example | What it shows |
| --- | --- |
| [01-hello](examples/01-hello) | An Express app with one controller |
| [02-vue-mvc](examples/02-vue-mvc) | A Vue 2 page served by a controller |
| [03-vue-ssr](examples/03-vue-ssr) | A Vue 2 page rendered on the server |
| [04-workbench](examples/04-workbench) | A larger Vue 2 app and its API, split into packages that plug into a shared shell |
| [05-event-stream](examples/05-event-stream) | Messages sent from one server to another |
| [06-vue-3-mvc](examples/06-vue-3-mvc) | Vue 3 pages served by a controller |
| [07-vue-3-app-packages](examples/07-vue-3-app-packages) | Vue 3 pages that each live in their own package |
| [08-vue-3-workbench](examples/08-vue-3-workbench) | A larger Vue 3 app, split into packages that plug into a shared shell |
| [09-vue-3-ssr](examples/09-vue-3-ssr) | A Vue 3 page rendered on the server |
| [10-vue-3-router](examples/10-vue-3-router) | A Vue 3 app with routes |
| [11-vue-3-i18n](examples/11-vue-3-i18n) | A Vue 3 app in more than one language |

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

### Vue

| Package | What it does |
| --- | --- |
| [vue-3](packages/vue-3) | Runs a Vue 3 app made of modules, with components that use services |
| [vue-3-i18n](packages/vue-3-i18n) | Translates a Vue 3 app, and loads each language when it is needed |
| [vue-3-router](packages/vue-3-router) | Lets each module add its own routes to a Vue 3 app |
| [vue](packages/vue) | Runs a Vue 2 app made of modules |
| [vue-i18n](packages/vue-i18n) | Translates a Vue 2 app |
| [vue-server](packages/vue-server) | Renders a Vue 2 app on the server |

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

You need a current release of Node.js 22, 24 or 26, [Yarn 1](https://classic.yarnpkg.com), and Redis on `localhost:6379` for the `queue-bullmq` tests.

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

## License

[MIT](LICENSE)
