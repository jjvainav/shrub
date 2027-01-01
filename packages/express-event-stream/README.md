# @shrub/express-event-stream

Carries messages between [shrub](https://github.com/jjvainav/shrub) servers over HTTP, with [server-sent events](https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events), so no separate message server has to run. It can also send events to a browser.

Modules send and receive with [messaging](https://github.com/jjvainav/shrub/tree/master/packages/messaging), and this package connects the servers. A message reaches the servers that are connected when it is sent. If you are new to shrub, start with [the core guide](https://github.com/jjvainav/shrub/blob/master/packages/core/README.md).

```bash
npm init -y
npm install @shrub/core @shrub/express @shrub/messaging @shrub/express-event-stream express@4.18.2
npm install --save-dev typescript @types/express@4
```

## Send a message from one server to another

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

`src/producer.ts` takes orders, and sends a message for each one:

```typescript
import { IModule, IModuleConfigurator } from "@shrub/core";
import { controller, ExpressFactory, ExpressModule, IExpressConfiguration, Post, Route } from "@shrub/express";
import { EventStreamChannel, ExpressEventStreamModule, IExpressEventStreamConfiguration } from "@shrub/express-event-stream";
import { IMessageProducer } from "@shrub/messaging";
import { NextFunction, Request, Response } from "express";

@Route("/orders")
class OrderController {
    constructor(@IMessageProducer private readonly producer: IMessageProducer) {
    }

    // other servers connect here to receive messages
    @EventStreamChannel("/events")
    connect(req: Request, res: Response, next: NextFunction): void {
        next();
    }

    @Post("/:id")
    async place(req: Request, res: Response): Promise<void> {
        await this.producer.send("orders:placed", { data: { id: req.params.id } });
        res.sendStatus(202);
    }
}

class OrderModule implements IModule {
    readonly name = "order";
    readonly dependencies = [ExpressModule, ExpressEventStreamModule];

    configure({ config }: IModuleConfigurator): void {
        config.get(IExpressEventStreamConfiguration).useProducer();
        config.get(IExpressConfiguration).use(controller(OrderController));
    }
}

async function start(): Promise<void> {
    const app = await ExpressFactory.useModules([OrderModule]).create();
    app.listen(3000, () => console.log("Orders on http://localhost:3000"));
}

start();
```

`src/consumer.ts` connects to it, and receives them:

```typescript
import { IModule, IModuleConfigurator } from "@shrub/core";
import { ExpressFactory, ExpressModule } from "@shrub/express";
import { ExpressEventStreamModule, IExpressEventStreamConfiguration } from "@shrub/express-event-stream";
import { IMessageService } from "@shrub/messaging";

class ReceiptModule implements IModule {
    readonly name = "receipt";
    readonly dependencies = [ExpressModule, ExpressEventStreamModule];

    async configure({ config, services }: IModuleConfigurator): Promise<void> {
        config.get(IExpressEventStreamConfiguration).addConsumer({
            endpoints: [{ url: "http://localhost:3000/orders/events" }]
        });

        const consumer = services.get(IMessageService).getConsumer();
        await consumer.subscribe("orders:*", message => console.log("Send a receipt for order", message.data.id));
    }
}

async function start(): Promise<void> {
    const app = await ExpressFactory.useModules([ReceiptModule]).create();
    app.listen(3001, () => console.log("Receipts on http://localhost:3001"));
}

start();
```

Build, then start each server in its own terminal:

```bash
npx tsc
node dist/producer.js
```

```bash
node dist/consumer.js
```

Place an order:

```bash
curl -X POST http://localhost:3000/orders/1001
```

The consumer prints `Send a receipt for order 1001`.

## Check who can connect

Anyone who can reach the endpoint receives the messages, so check who is asking. The stream opens when the method calls `next`:

```typescript
@EventStreamChannel("/events")
connect(req: Request, res: Response, next: NextFunction): void {
    const token = process.env.EVENTS_TOKEN;
    if (!token || req.headers.authorization !== `Bearer ${token}`) {
        res.sendStatus(401);
        return;
    }

    next();
}
```

The consumer sends the token with its requests:

```typescript
config.get(IExpressEventStreamConfiguration).addConsumer({
    endpoints: [{ url: "http://localhost:3000/orders/events" }],
    interceptors: {
        beforeRequest: request => request.withHeader("authorization", `Bearer ${process.env.EVENTS_TOKEN}`)
    }
});
```

Build, then start each server in its own terminal, with the same `EVENTS_TOKEN`:

```bash
npx tsc
EVENTS_TOKEN=a-long-secret node dist/producer.js
```

```bash
EVENTS_TOKEN=a-long-secret node dist/consumer.js
```

To limit which channels an endpoint gives out, name a pattern, such as `@EventStreamChannel("/events", "orders:*")`.

## Send events to a browser

`@EventStream` opens a stream that the browser reads with [`EventSource`](https://developer.mozilla.org/en-US/docs/Web/API/EventSource). This controller, in `src/consumer.ts`, passes each order on to whoever has the stream open:

```typescript
import { controller, IExpressConfiguration, Route } from "@shrub/express";
import { EventStream } from "@shrub/express-event-stream";
import { IMessageConsumer } from "@shrub/messaging";
import { NextFunction, Request, Response } from "express";

@Route("/orders")
class OrderUpdatesController {
    constructor(@IMessageConsumer private readonly consumer: IMessageConsumer) {
    }

    @EventStream("/updates")
    async updates(req: Request, res: Response, next: NextFunction): Promise<void> {
        const stream = req.context.eventStream!;
        const subscription = await this.consumer.subscribe("orders:*", message => stream.send(message.data));
        stream.onClose(() => subscription.unsubscribe());

        // opens the stream
        next();
    }
}
```

Add it in the `configure` of `ReceiptModule`:

```typescript
config.get(IExpressConfiguration).use(controller(OrderUpdatesController));
```

Check who is asking here too, before calling `next`. `EventSource` can't send the header above, so use what a browser does send, such as a session cookie. To watch the stream, run this and place an order:

```bash
curl -N http://localhost:3001/orders/updates
```

A page served by the same server reads it like this:

```javascript
new EventSource("/orders/updates").onmessage = event => console.log(JSON.parse(event.data));
```
