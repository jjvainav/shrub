import { JobType, QueueManager } from "../src/manager";
import { IJob, IWorker } from "../src/queue";
import { IQueueAdapterService, IQueueService, QueueService } from "../src/service";

export type TestJobs = {
    bar: JobType<IBarData, IReturnValue>,
    foo: JobType<IFooData, IReturnValue>,
    test: JobType<ITestData>,
    test2: JobType
};

interface IFooData {
    readonly foo: string;
}

interface IBarData {
    readonly bar: string;
}

interface ITestData {
    readonly test: string;
}

interface IReturnValue {
    readonly success: boolean;
}

interface ITestJob<TData = any, TReturnValue = any> extends IJob<TData, TReturnValue> {
    finish(returnValue: TReturnValue): void;
}

interface ITestWorker extends IWorker {
    run(job: IJob): Promise<any>;
}

function createTestJob<TData = any, TReturnValue = any>(name: string, data: TData): ITestJob<TData, TReturnValue> {
    let finish: (returnValue: TReturnValue) => void;
    const waitUntilFinished = new Promise<TReturnValue>(resolve => finish = resolve);

    return {
        id: "1",
        name,
        data,
        finish: returnValue => finish(returnValue),
        isActive: Promise.resolve(true),
        isCompleted: Promise.resolve(false),
        isFailed: Promise.resolve(false),
        progress: 0,
        updateProgress: () => Promise.resolve(),
        waitUntilFinished: () => waitUntilFinished
    };
}

describe("queue manager", () => {
    let manager: QueueManager<TestJobs>;
    let service: IQueueService & IQueueAdapterService;
    let closed: string[];
    let waitForClose: Promise<void>;

    beforeEach(() => {
        service = new QueueService();
        closed = [];
        waitForClose = Promise.resolve();
        service.register({
            getQueue: name => ({
                name,
                add: options => Promise.resolve(createTestJob(options.name || "", options.data || {})),
                close: async () => {
                    closed.push(name);
                    await waitForClose;
                },
                createWorker: optionsOrCallback => {
                    const callback = typeof optionsOrCallback === "function" ? optionsOrCallback : optionsOrCallback.callback;
                    return <IWorker><unknown>{ 
                        run: (job: ITestJob) => callback(job).then(returnValue => {
                            job.finish(returnValue);
                            return returnValue;
                        })
                    };
                },
                waitUntilReady: () => Promise.resolve(),
            })
        });

        manager = new QueueManager(service);
    });

    afterEach(async () => {
        await manager.dispose();
    });

    test.each(["", "app:"])("close one queue with prefix '%s'", async prefix => {
        manager = new QueueManager(service, prefix);
        const getQueue = jest.spyOn(service, "getQueue");
        await manager.add("foo", { foo: "first" });
        await manager.add("bar", { bar: "other" });

        await manager.close("foo");
        await manager.close("foo");
        expect(closed).toEqual([prefix + "foo"]);
        expect(getQueue).toHaveBeenCalledTimes(2);

        await manager.add("foo", { foo: "next" });
        expect(getQueue).toHaveBeenCalledTimes(3);
        await manager.close();
        expect(closed).toEqual([prefix + "foo", prefix + "bar", prefix + "foo"]);
    });

    test("close only the queue with an empty job name", async () => {
        const emptyNameManager = new QueueManager<{ "": JobType, other: JobType }>(service, "app:");
        await emptyNameManager.add("", {});
        await emptyNameManager.add("other", {});

        await emptyNameManager.close("");
        expect(closed).toEqual(["app:"]);
        await emptyNameManager.dispose();
        expect(closed).toEqual(["app:", "app:other"]);
    });

    test.each(["dispose", "named close"])("dispose waits for an in-progress %s", async firstCall => {
        await manager.add("foo", { foo: "running" });

        let releaseClose!: () => void;
        waitForClose = new Promise<void>(resolve => releaseClose = resolve);
        const firstClose = firstCall === "dispose" ? manager.dispose() : manager.close("foo");
        let disposed = false;
        const secondClose = manager.dispose().then(() => {
            disposed = true;
        });

        try {
            // Let ready promises settle while the queue close remains blocked.
            await new Promise<void>(resolve => setTimeout(resolve, 0));
            expect(disposed).toBe(false);
            expect(closed).toEqual(["foo"]);
        }
        finally {
            releaseClose();
            await Promise.all([firstClose, secondClose]);
        }

        expect(disposed).toBe(true);
        expect(closed).toEqual(["foo"]);
    });

    test("a named close waits for the previous queue but leaves other names independent", async () => {
        manager = new QueueManager(service, "app:");
        await manager.add("foo", { foo: "first" });
        let releaseClose!: () => void;
        waitForClose = new Promise<void>(resolve => releaseClose = resolve);
        const first = manager.close("foo");

        waitForClose = Promise.resolve();
        await manager.add("foo", { foo: "next" });
        await manager.add("bar", { bar: "other" });
        let finished = false;
        const second = manager.close("foo").then(() => { finished = true; });
        try {
            await manager.close("bar");
            await new Promise<void>(resolve => setTimeout(resolve, 0));
            expect(finished).toBe(false);
            expect(closed).toEqual(["app:foo", "app:foo", "app:bar"]);
        }
        finally {
            releaseClose();
            await Promise.all([first, second]);
        }
        expect(finished).toBe(true);
    });

    test("dispose reports a failed close after the other queue finishes", async () => {
        await manager.add("foo", { foo: "running" });
        await manager.add("bar", { bar: "failing" });
        let releaseClose!: () => void;
        waitForClose = new Promise<void>(resolve => releaseClose = resolve);
        const first = manager.close("foo");

        const failure = new Error("close failed");
        waitForClose = Promise.reject(failure);
        let reported: unknown;
        const disposal = manager.dispose().catch(error => { reported = error; });
        try {
            await new Promise<void>(resolve => setTimeout(resolve, 0));
            expect(reported).toBeUndefined();
        }
        finally {
            releaseClose();
            await Promise.all([first, disposal]);
        }
        expect(reported).toBe(failure);
    });

    // these tests are mainly used to test typings for use with the queue manager, so you should not see any typescript errors

    test("process job with typed data and return value", async () => {
        const job = await manager.add("foo", { foo: "foo" });
        const worker = <ITestWorker>manager.process("foo", job => {
            const foo = job.data.foo;
            return Promise.resolve({ success: foo === "foo" });
        });

        worker.run(<ITestJob>job);
        const returnValue = await job!.waitUntilFinished();

        expect(returnValue.success).toBe(true);
    });

    test("process job with typed data but no return value", async () => {
        const job = await manager.add("test", { test: "test" });
        // since the test job does not define a return value it is expected to be void
        const worker = <ITestWorker>manager.process("test", async job => {});

        worker.run(<ITestJob>job);
        const returnValue = await job!.waitUntilFinished();

        expect(returnValue).toBeUndefined();
    });

    test("process job with no typed data or return value", async () => {
        const job = await manager.add("test2", {});
        const worker = <ITestWorker>manager.process("test2", async job => {});

        worker.run(<ITestJob>job);
        const returnValue = await job!.waitUntilFinished();

        expect(returnValue).toBeUndefined();
    });
});