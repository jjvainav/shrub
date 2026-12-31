import IORedis from "ioredis";
import { redisConnection } from "./setup";

export function delay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
}

export async function removeAllQueueData(queueName: string): Promise<void> {
    const client = new IORedis(redisConnection);
    const pattern = `bull:${queueName}:*`;
    return new Promise<void>((resolve, reject) => {
        const stream = client.scanStream({ match: pattern });
        stream.on("data", async (keys: string[]) => {
            if (keys.length) {
                const pipeline = client.pipeline();
                keys.forEach(key => pipeline.del(key));
                pipeline.exec().catch(error => reject(error));
            }
        });
        stream.on("end", () => resolve());
        stream.on("error", error => reject(error));
    })
    .then(async () => { await client.quit() })
    .catch(async err => {
        await client.quit();
        throw err;
    });
}

export async function waitUntil(condition: () => boolean): Promise<void> {
    const deadline = Date.now() + 3000;
    while (!condition()) {
        if (Date.now() > deadline) {
            throw new Error(`Timed out waiting until ${condition}`);
        }

        await delay(5);
    }
}
