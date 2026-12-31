import { ModuleLoader } from "@shrub/core";
import { IQueueService } from "@shrub/queue";
import IORedis from "ioredis";
import { IQueueBullMQConfiguration, IQueueBullMQOptions, QueueBullMQModule } from "../src/module";

export const redisConnection = { host: "localhost", port: 6379 };

export interface ITestContext {
    readonly done: () => Promise<void>;
    readonly queueService: IQueueService;
}

export function setup(options?: Partial<IQueueBullMQOptions>): Promise<ITestContext> {
    return ModuleLoader.load([{
        name: "Test Module",
        dependencies: [QueueBullMQModule],
        configure: ({ config }) => {
            config.get(IQueueBullMQConfiguration).useQueue({                
                connection: options && options.connection || redisConnection,
                enableEvents: true,
                queueNamePatterns: options && options.queueNamePatterns
            });
        }
    }])
    .then(collection => ({ 
        done: () => collection.dispose(),
        queueService: collection.services.get(IQueueService) 
    }));
}

/** Without Redis the queues keep trying to connect, so each test would time out without saying why. */
export async function verifyRedisConnection(): Promise<void> {
    const client = new IORedis({
        ...redisConnection,
        commandTimeout: 2000,
        connectTimeout: 2000,
        // the ready check would wait for as long as Redis is loading its data, and the reason would be lost
        enableReadyCheck: false,
        lazyConnect: true,
        retryStrategy: () => null
    });

    // a failed connection gives its reason here, and connect() only says that the connection is closed
    let connectionError: Error | undefined;
    client.on("error", error => connectionError = error);

    try {
        await client.connect();
        await client.ping().finally(() => client.disconnect());
    }
    catch (error) {
        const reason = connectionError || <Error>error;
        throw new Error(`The queue-bullmq tests need Redis on ${redisConnection.host}:${redisConnection.port}, and checking it failed: ${reason.message}`);
    }
}
