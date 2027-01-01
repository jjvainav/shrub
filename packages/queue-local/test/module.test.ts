import { ModuleLoader } from "@shrub/core";
import { IJob, IQueue, IQueueService } from "@shrub/queue";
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

describe("jobs", () => {
    afterEach(() => {
        jest.useRealTimers();
    });

    test("wait for a job that returns a result", async () => {
        const queue = await setupQueue();
        queue.createWorker(async () => "foo");

        const job = await queue.add({ name: "test-job" });

        await expect(job.waitUntilFinished()).resolves.toBe("foo");
        expect(await job.isCompleted).toBe(true);
        expect(await job.isFailed).toBe(false);
    });

    test("wait for a job that fails", async () => {
        const queue = await setupQueue();
        queue.createWorker(async () => { throw new Error("The job failed."); });

        const job = await queue.add({ name: "test-job" });

        await expect(job.waitUntilFinished()).rejects.toThrow("The job failed.");
        expect(await job.isActive).toBe(false);
        expect(await job.isCompleted).toBe(false);
        expect(await job.isFailed).toBe(true);
    });

    test("wait for a job that fails before its worker returns a promise", async () => {
        const queue = await setupQueue();
        queue.createWorker(() => { throw new Error("The job failed."); });

        const job = await queue.add({ name: "test-job" });

        await expect(job.waitUntilFinished()).rejects.toThrow("The job failed.");
        expect(await job.isActive).toBe(false);
        expect(await job.isFailed).toBe(true);
    });

    test("raise an event with the result when a job completes", async () => {
        const queue = await setupQueue();
        const worker = queue.createWorker(async () => "foo");
        const onJobCompleted = jest.fn();
        worker.onJobCompleted(onJobCompleted);

        const job = await queue.add({ name: "test-job" });
        await job.waitUntilFinished();

        expect(onJobCompleted).toHaveBeenCalledTimes(1);
        expect(onJobCompleted).toHaveBeenCalledWith({ job, returnValue: "foo" });
    });

    test("raise an event with the error when a job fails", async () => {
        const queue = await setupQueue();
        const error = new Error("The job failed.");
        const worker = queue.createWorker(async () => { throw error; });
        const onJobFailed = jest.fn();
        worker.onJobFailed(onJobFailed);

        const job = await queue.add({ name: "test-job" });
        await expect(job.waitUntilFinished()).rejects.toBe(error);

        expect(onJobFailed).toHaveBeenCalledTimes(1);
        expect(onJobFailed).toHaveBeenCalledWith({ job, error });
    });

    test("process the next job after a job fails", async () => {
        const queue = await setupQueue();
        queue.createWorker(async (job: IJob) => {
            if (job.name === "failing-job") {
                throw new Error("The job failed.");
            }

            return "foo";
        });

        await queue.add({ name: "failing-job" });
        const job = await queue.add({ name: "test-job" });

        await expect(job.waitUntilFinished()).resolves.toBe("foo");
    });

    test("a job can fail without anyone waiting for it", async () => {
        const queue = await setupQueue();
        const worker = queue.createWorker(async () => { throw new Error("The job failed."); });
        const failed = new Promise(resolve => worker.onJobFailed(resolve));

        const job = await queue.add({ name: "test-job" });
        await failed;
        // jest fails the test for an unhandled rejection, which is reported only after pending promises have run
        await new Promise(resolve => setTimeout(resolve, 0));

        expect(await job.isFailed).toBe(true);
    });

    test("a job delayed by 60 days runs at its due time", async () => {
        jest.useFakeTimers({ now: new Date("2020-01-01T00:00:00Z") });
        const queue = await setupQueue();
        const callback = jest.fn(async () => "done");
        queue.createWorker(callback);
        const delay = 60 * 24 * 60 * 60 * 1000;
        const job = await queue.add({ name: "test-job", delay });

        await jest.advanceTimersByTimeAsync(1);
        expect(callback).not.toHaveBeenCalled();
        await jest.advanceTimersByTimeAsync(delay - 2);
        expect(callback).not.toHaveBeenCalled();
        await jest.advanceTimersByTimeAsync(1);

        expect(callback).toHaveBeenCalledTimes(1);
        await expect(job.waitUntilFinished()).resolves.toBe("done");
    });

    test("a monthly job runs once at each scheduled date", async () => {
        const start = new Date(2020, 0, 1);
        const firstRun = new Date(2020, 1, 1);
        const secondRun = new Date(2020, 2, 1);
        jest.useFakeTimers({ now: start });
        const queue = await setupQueue();
        const runTimes: number[] = [];
        queue.createWorker(async () => { runTimes.push(Date.now()); });
        await queue.add({ name: "test-job", repeat: { cron: "0 0 1 * *" } });

        await jest.advanceTimersByTimeAsync(1);
        expect(runTimes).toEqual([]);
        await jest.advanceTimersByTimeAsync(firstRun.getTime() - Date.now() - 1);
        expect(runTimes).toEqual([]);
        await jest.advanceTimersByTimeAsync(1);
        expect(runTimes).toEqual([firstRun.getTime()]);
        await jest.advanceTimersByTimeAsync(secondRun.getTime() - Date.now() - 1);
        expect(runTimes).toEqual([firstRun.getTime()]);
        await jest.advanceTimersByTimeAsync(1);
        expect(runTimes).toEqual([firstRun.getTime(), secondRun.getTime()]);
    });

    test("a repeating job keeps repeating after it succeeds", async () => {
        jest.useFakeTimers({ now: new Date("2020-01-01T00:00:30Z") });
        const queue = await setupQueue();
        const callback = jest.fn(async () => {});
        queue.createWorker(callback);

        await queue.add({ name: "test-job", repeat: { cron: "* * * * *" } });
        await jest.advanceTimersByTimeAsync(3 * 60 * 1000);

        expect(callback).toHaveBeenCalledTimes(3);
    });

    test("a repeating job keeps repeating after it fails", async () => {
        jest.useFakeTimers({ now: new Date("2020-01-01T00:00:30Z") });
        const queue = await setupQueue();
        const callback = jest.fn(async () => { throw new Error("The job failed."); });
        queue.createWorker(callback);

        await queue.add({ name: "test-job", repeat: { cron: "* * * * *" } });
        await jest.advanceTimersByTimeAsync(3 * 60 * 1000);

        expect(callback).toHaveBeenCalledTimes(3);
    });
});
