import { ModuleLoader } from "@shrub/core";
import { IJob, IQueue, IQueueService } from "@shrub/queue";
import { IQueueLocalConfiguration, QueueLocalModule } from "../src/module";

async function setupQueue(): Promise<IQueue> {
    const { services } = await ModuleLoader.load([{
        name: "Test Module",
        dependencies: [QueueLocalModule],
        configure: ({ config }) => config.get(IQueueLocalConfiguration).useQueue()
    }]);

    return services.get(IQueueService).getQueue("test-queue");
}

describe("module", () => {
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
