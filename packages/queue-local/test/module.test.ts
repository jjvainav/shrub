import { ModuleLoader } from "@shrub/core";
import { IQueue, IQueueService } from "@shrub/queue";
import { IQueueLocalConfiguration, QueueLocalModule } from "../src/module";

async function setupQueue(): Promise<IQueue> {
    const collection = await ModuleLoader.load([{
        name: "Test Module",
        dependencies: [QueueLocalModule],
        configure: ({ config }) => {
            config.get(IQueueLocalConfiguration).useQueue();
        }
    }]);

    return collection.services.get(IQueueService).getQueue("test-queue");
}

function createWorkers(queue: IQueue, ...names: string[]) {
    const workersThatRan: string[] = [];
    const workers = names.map(name => queue.createWorker(async () => { workersThatRan.push(name); }));

    return { workers, workersThatRan };
}

async function runJobs(queue: IQueue, count: number): Promise<void> {
    for (let i = 0; i < count; i++) {
        const job = await queue.add({ name: "test-job" });
        await job.waitUntilFinished();
    }
}

describe("workers", () => {
    test("take turns", async () => {
        const queue = await setupQueue();
        const { workersThatRan } = createWorkers(queue, "first", "second", "third");

        await runJobs(queue, 6);

        expect(workersThatRan).toEqual(["first", "second", "third", "first", "second", "third"]);
    });

    test("start over when the last worker is closed while next in turn", async () => {
        const queue = await setupQueue();
        const { workers, workersThatRan } = createWorkers(queue, "first", "second", "third");

        await runJobs(queue, 2);
        await workers[2].close();
        await runJobs(queue, 2);

        expect(workersThatRan).toEqual(["first", "second", "first", "second"]);
    });

    test("keep their turns when a worker that already had one is closed", async () => {
        const queue = await setupQueue();
        const { workers, workersThatRan } = createWorkers(queue, "first", "second", "third");

        await runJobs(queue, 1);
        await workers[0].close();
        await runJobs(queue, 2);

        expect(workersThatRan).toEqual(["first", "second", "third"]);
    });
});
