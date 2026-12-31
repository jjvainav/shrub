import { IJob, IQueue, IWorkerOptions } from "@shrub/queue";
import createId from "@sprig/unique-id";
import { ITestContext, setup, verifyRedisConnection } from "./setup";
import { delay, waitUntil } from "./utils";

/** Holds the running jobs until the worker has been asked to close, so the result doesn't depend on how fast jobs are added. */
async function closeWorkerWithRunningJobs(queue: IQueue, jobValues: number[], { callback, concurrency }: Required<IWorkerOptions>) {
    let startedCount = 0;
    const results: any[] = [];
    let releaseJobs!: () => void;
    const jobsReleased = new Promise<void>(resolve => releaseJobs = resolve);

    const worker = queue.createWorker({
        callback: async job => {
            startedCount++;
            await jobsReleased;
            return callback(job);
        },
        concurrency
    });
    worker.onJobCompleted(({ returnValue }) => results.push(returnValue));

    try {
        await worker.waitUntilReady();

        for (const value of jobValues) {
            await queue.add({ name: "test-job", data: { value } });
        }

        await waitUntil(() => startedCount >= concurrency);
        // give a worker that ignores its concurrency time to start more
        await delay(100);

        const closing = worker.close();
        const closedBeforeJobsFinished = await Promise.race([closing.then(() => true), delay(100).then(() => false)]);
        releaseJobs();
        await closing;

        return { startedCount, results, closedBeforeJobsFinished };
    }
    finally {
        // a failure above would otherwise leave the queue waiting for the held jobs when it closes
        releaseJobs();
    }
}

describe("module", () => {
    let context: ITestContext;
    let queue: IQueue;

    beforeAll(verifyRedisConnection);

    beforeEach(async () => {
        context = await setup();
        queue = context.queueService.getQueue("test-queue-" + createId());
    });

    afterEach(async () => {
        // Jest gets here without a queue when Redis can't be reached
        if (!queue) {
            return;
        }

        await queue.close();
        await context.done();
        await context.removeAllQueueData(queue.name);
    });

    test.each(["worker", "queue"])("queue and worker close wait for a running job when the %s closes first", async first => {
        let started = false;
        let finished = false;
        let releaseJobs!: () => void;
        const jobsReleased = new Promise<void>(resolve => releaseJobs = resolve);
        const worker = queue.createWorker(async () => {
            started = true;
            await jobsReleased;
            finished = true;
        });

        try {
            await queue.add({ name: "test-job" });
            await waitUntil(() => started);

            const closing = first === "worker" ? worker.close() : queue.close();
            const queueResult = queue.close().then(() => finished);
            const workerResult = worker.close().then(() => finished);
            // Give a close that returns too early time to resolve before the job finishes.
            await delay(100);
            releaseJobs();

            await closing;
            expect(await queueResult).toBe(true);
            expect(await workerResult).toBe(true);
        }
        finally {
            releaseJobs();
        }
    });

    test("queue simple job before starting worker", async () => {
        const job = await queue.add({ name: "test-job" });

        let queuedJob: IJob | undefined;
        const worker = queue.createWorker(async job => queuedJob = job);

        await worker.waitUntilReady();
        await job.waitUntilFinished();
        await worker.close();

        expect(queuedJob).toBeDefined();
        expect(queuedJob!.id).toBe(job.id);
    });

    test("queue simple job after starting worker", async () => {
        let queuedJob: IJob | undefined;
        const worker = queue.createWorker(async job => queuedJob = job);
        await worker.waitUntilReady();

        const job = await queue.add({ name: "test-job" });
        await job.waitUntilFinished();
        await worker.close();

        expect(queuedJob).toBeDefined();
        expect(queuedJob!.id).toBe(job.id);
    });

    test("queue simple job that return a result", async () => {
        const worker = queue.createWorker(() => new Promise(resolve => setTimeout(() => resolve("foo"), 0)));
        await worker.waitUntilReady();

        const job = await queue.add({ name: "test-job" });
        const result = await job.waitUntilFinished();
        await worker.close();

        expect(result).toBe("foo");
    });

    test("queue simple job that return an empty object as a result", async () => {
        const worker = queue.createWorker(() => new Promise(resolve => setTimeout(() => resolve({}), 0)));
        await worker.waitUntilReady();

        const job = await queue.add({ name: "test-job" });
        const result = await job.waitUntilFinished();
        await worker.close();

        expect(result).toBeDefined();
    });

    test("queue multiple jobs and wait for each", async () => {
        const worker = queue.createWorker(job => new Promise(resolve => setTimeout(() => resolve(job.data.value), 0)));
        await worker.waitUntilReady();

        const job1 = await queue.add({ name: "test-job", data: { value: 1 } });
        const job2 = await queue.add({ name: "test-job", data: { value: 2 } });
        const job3 = await queue.add({ name: "test-job", data: { value: 3 } });
        const result1 = await job1.waitUntilFinished();
        const result2 = await job2.waitUntilFinished();
        const result3 = await job3.waitUntilFinished();
        await worker.close();

        expect(result1).toBe(1);
        expect(result2).toBe(2);
        expect(result3).toBe(3);
    });

    test("queue multiple jobs and wait for all", async () => {
        const worker = queue.createWorker(job => new Promise(resolve => setTimeout(() => resolve(job.data.value), 0)));
        await worker.waitUntilReady();

        const job1 = await queue.add({ name: "test-job", data: { value: 1 } });
        const job2 = await queue.add({ name: "test-job", data: { value: 1 } });
        const job3 = await queue.add({ name: "test-job", data: { value: 1 } });
        const result = await Promise.all([
            job1.waitUntilFinished(), 
            job2.waitUntilFinished(), 
            job3.waitUntilFinished()
        ]);
        
        await worker.close();

        expect(result[0]).toBe(1);
        expect(result[1]).toBe(1);
        expect(result[2]).toBe(1);
    });

    test("queue multiple jobs that return a value with custom concurrency and wait for close", async () => {
        const { startedCount, results, closedBeforeJobsFinished } = await closeWorkerWithRunningJobs(queue, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], {
            callback: async job => job.data.value,
            concurrency: 5
        });

        expect(startedCount).toBe(5);
        expect(closedBeforeJobsFinished).toBe(false);
        expect(results.sort()).toEqual([1, 2, 3, 4, 5]);
    });

    test("queue multiple jobs that return void with custom concurrency and wait for close", async () => {
        const { startedCount, results, closedBeforeJobsFinished } = await closeWorkerWithRunningJobs(queue, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], {
            callback: async () => {},
            concurrency: 5
        });

        expect(startedCount).toBe(5);
        expect(closedBeforeJobsFinished).toBe(false);
        expect(results).toEqual([undefined, undefined, undefined, undefined, undefined]);
    });

    test("queue multiple simple jobs with the same job name before starting worker", async () => {
        const job1 = await queue.add({ name: "test-job" });
        const job2 = await queue.add({ name: "test-job" });

        const jobs: IJob[] = [];
        const worker = queue.createWorker(async job => jobs.push(job));
        
        await worker.waitUntilReady();
        await job1.waitUntilFinished();
        await job2.waitUntilFinished();
        await worker.close();

        expect(jobs).toHaveLength(2);
    });

    test("queue multiple simple jobs with the same job name after starting worker", async () => {
        const jobs: IJob[] = [];
        const worker = queue.createWorker(async job => jobs.push(job));
        await worker.waitUntilReady();

        const job1 = await queue.add({ name: "test-job" });
        const job2 = await queue.add({ name: "test-job" });
        await job1.waitUntilFinished();
        await job2.waitUntilFinished();
        await worker.close();

        expect(jobs).toHaveLength(2);
    });

    test("queue multiple simple jobs with a custom concurrency higher than 1", async () => {
        const job1 = await queue.add({ name: "test-job" });
        const job2 = await queue.add({ name: "test-job" });
        const job3 = await queue.add({ name: "test-job" });

        const jobs: IJob[] = [];
        const worker = queue.createWorker({
            callback: async job => jobs.push(job),
            concurrency: 10
        });
        
        await worker.waitUntilReady();
        await job1.waitUntilFinished();
        await job2.waitUntilFinished();
        await job3.waitUntilFinished();
        await worker.close();

        expect(jobs).toHaveLength(3);
    });
});
