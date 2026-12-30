# @shrub/messaging

Sends and receives messages on named channels in a [shrub](https://github.com/jjvainav/shrub) app. Modules use one API, and the app chooses a message broker that carries the messages, so parts of an app can tell each other what happened without depending on each other.

If you are new to shrub, start with [the core guide](https://github.com/jjvainav/shrub/blob/master/packages/core/README.md).

This package needs a broker to carry the messages:

| Broker | Where messages go |
| --- | --- |
| [messaging-local](https://github.com/jjvainav/shrub/tree/master/packages/messaging-local) | To subscribers in the same process |
| [express-event-stream](https://github.com/jjvainav/shrub/tree/master/packages/express-event-stream) | To other servers and browsers, over HTTP |

```bash
npm install @shrub/core @shrub/messaging @shrub/messaging-local
```

Turn on `experimentalDecorators` in your `tsconfig.json`. This package currently needs Node, so it doesn't work in a browser.

## Send and receive messages

In this app, one module sends a message when an order is placed, and another receives it. Neither knows about the other, or about the broker.

```typescript
import { createService, IModule, IModuleConfigurator, IServiceRegistration, ModuleLoader, Transient } from "@shrub/core";
import { IMessageProducer, IMessageService, MessagingModule } from "@shrub/messaging";
import { IMessagingLocalConfiguration, MessagingLocalModule } from "@shrub/messaging-local";

const IOrderService = createService<IOrderService>("order-service");
interface IOrderService {
    placeOrder(id: string): Promise<void>;
}

@Transient
class OrderService implements IOrderService {
    constructor(@IMessageProducer private readonly producer: IMessageProducer) {
    }

    placeOrder(id: string): Promise<void> {
        return this.producer.send("orders:placed", { data: { id } });
    }
}

class OrderModule implements IModule {
    readonly name = "order";
    readonly dependencies = [MessagingModule];

    configureServices(registration: IServiceRegistration): void {
        registration.register(IOrderService, OrderService);
    }
}

class ReceiptModule implements IModule {
    readonly name = "receipt";
    readonly dependencies = [MessagingModule];

    async configure({ services }: IModuleConfigurator): Promise<void> {
        const consumer = services.get(IMessageService).getConsumer();
        await consumer.subscribe("orders:*", message => console.log("Send a receipt for order", message.data.id));
    }
}

class BrokerModule implements IModule {
    readonly name = "broker";
    readonly dependencies = [MessagingLocalModule];

    configure({ config }: IModuleConfigurator): void {
        config.get(IMessagingLocalConfiguration).useLocalMessaging();
    }
}

async function start(): Promise<void> {
    const modules = await ModuleLoader.load([BrokerModule, OrderModule, ReceiptModule]);
    await modules.services.get(IOrderService).placeOrder("1001");
}

start();
```

- **The broker comes first.** Subscribing or sending fails when no broker handles the channel, so list the module that sets one up before the modules that subscribe.
- **A channel is any name you choose.** A subscriber can use `*` to match several channels, and its handler gets the channel's name as a second argument.
- **A message has an `id`, `data` and `metadata`.** The broker sets the `id`. `metadata` holds text or numbers that describe the message, and you can set it when sending.
- **A subscription can be ended.** `subscribe` returns it, and its `unsubscribe` method stops the messages.

## Name a subscription

To name a subscription, pass options with a `subscriptionId` in place of the handler. With `express-event-stream`, each message goes to only one of the subscribers with the same id, so several copies of a server can share the work. `messaging-local` doesn't share messages yet: only the first subscriber with an id gets them, so give each subscriber its own id.

```typescript
import { IMessageConsumer, ISubscription } from "@shrub/messaging";

export function subscribeToOrders(consumer: IMessageConsumer): Promise<ISubscription> {
    return consumer.subscribe("orders:*", {
        subscriptionId: "receipts",
        handler: async message => console.log("Send a receipt for order", message.data.id)
    });
}
```

## Use another broker

To carry messages with another system, implement `IMessageBrokerAdapter` and register it with `IMessagingConfiguration`:

```typescript
import { IModule, IModuleConfigurator } from "@shrub/core";
import { IMessageBrokerAdapter, IMessagingConfiguration, MessagingModule } from "@shrub/messaging";

const adapter: IMessageBrokerAdapter = {
    getChannelConsumer: channelNamePattern => ({
        subscribe: async options => {
            // start passing messages that match channelNamePattern to options.handler
            return { unsubscribe: async () => { /* stop passing messages */ } };
        }
    }),
    getChannelProducer: channelName => ({
        send: async message => { /* send the message on channelName */ }
    })
};

export class CustomBrokerModule implements IModule {
    readonly name = "custom-broker";
    readonly dependencies = [MessagingModule];

    configure({ config }: IModuleConfigurator): void {
        config.get(IMessagingConfiguration).useMessageBroker(adapter);
    }
}
```

Return `undefined` from either method for a channel the broker doesn't handle. An app can register several brokers, and each one that handles a channel is used.

## Related packages

[messaging-events](https://github.com/jjvainav/shrub/tree/master/packages/messaging-events) builds on this one to publish events, and route each to its handlers by type.
