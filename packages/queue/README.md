# @shrub/queue

Adds jobs to queues and processes them in a [shrub](https://github.com/jjvainav/shrub) app. Modules use one API, and the app chooses what runs the queues, so the same code can use a queue in memory on your computer and Redis in production.

Use it for work that shouldn't hold up a request, or that runs on a schedule. If you are new to shrub, start with [the core guide](https://github.com/jjvainav/shrub/blob/master/packages/core/README.md).

This package needs an adapter to run the queues:

| Adapter | Where jobs run |
| --- | --- |
| [queue-local](https://github.com/jjvainav/shrub/tree/master/packages/queue-local) | In memory, in the same process. Jobs are lost when it stops. |
| [queue-bullmq](https://github.com/jjvainav/shrub/tree/master/packages/queue-bullmq) | In any process connected to the same Redis, with [BullMQ](https://bullmq.io) |

```bash
npm install @shrub/core @shrub/queue @shrub/queue-local
```

Both adapters currently need Node, so they don't work in a browser.

## Add and process jobs

```typescript
import { IModule, IModuleConfigurator, ModuleLoader } from "@shrub/core";
import { createQueueName, IQueueService, QueueModule } from "@shrub/queue";
import { IQueueLocalConfiguration, QueueLocalModule } from "@shrub/queue-local";

interface IResizeImage {
    readonly file: string;
    readonly width: number;
}

const ResizeQueue = createQueueName<IResizeImage, string>("resize-image");

class ResizeModule implements IModule {
    readonly name = "resize";
    readonly dependencies = [QueueModule];

    configure({ services }: IModuleConfigurator): void {
        const queue = services.get(IQueueService).getQueue(ResizeQueue);
        queue.createWorker(async job => `${job.data.width}-${job.data.file}`);
    }
}

class QueueAdapterModule implements IModule {
    readonly name = "queue-adapter";
    readonly dependencies = [QueueLocalModule];

    configure({ config }: IModuleConfigurator): void {
        config.get(IQueueLocalConfiguration).useQueue();
    }
}

async function start(): Promise<void> {
    const modules = await ModuleLoader.load([QueueAdapterModule, ResizeModule]);
    const queue = modules.services.get(IQueueService).getQueue(ResizeQueue);

    const job = await queue.add({ data: { file: "cat.png", width: 200 } });
    console.log(await job.waitUntilFinished());
}

start();
```

- **The adapter comes first.** Getting a queue fails when no adapter handles it, so list the module that sets one up before the modules that use queues.
- **The worker comes before the jobs.** `queue-local` drops a job that is ready to run when its queue has no worker.
- **`createQueueName` gives a queue its types.** The first is the data a job carries, and the second is what the worker returns. A plain string works too, without types.
- **A worker reports what happens** through `onJobActive`, `onJobProgress`, `onJobCompleted` and `onJobFailed`.

## Delay or repeat a job

```typescript
import { IQueue } from "@shrub/queue";

export async function scheduleReports(queue: IQueue): Promise<void> {
    // once, in a minute
    await queue.add({ name: "report", delay: 60000 });

    // every day at 6:00
    await queue.add({ name: "report", repeat: { cron: "0 6 * * *" } });
}
```

Set `immediate: true` next to `cron` to also run the job right away.

## Run the queues on Redis

Install `@shrub/queue-bullmq`, and change only the module that sets up the adapter:

```typescript
import { IModule, IModuleConfigurator } from "@shrub/core";
import { IQueueBullMQConfiguration, QueueBullMQModule } from "@shrub/queue-bullmq";

export class QueueAdapterModule implements IModule {
    readonly name = "queue-adapter";
    readonly dependencies = [QueueBullMQModule];

    configure({ config }: IModuleConfigurator): void {
        config.get(IQueueBullMQConfiguration).useQueue({
            connection: { host: "localhost", port: 6379 },
            enableEvents: true
        });
    }
}
```

`waitUntilFinished` needs `enableEvents`. Leave it out when nothing waits for a job.

An app can use both adapters. Give each one `queueNamePatterns`, such as `["email-*"]`, to say which queues it handles.
