import { IJob, IJobRepeatOptions, IQueue, IWorker, WorkerCallback } from "./queue";
import { IQueueService } from "./service";

export type JobData<T> = T extends JobType<infer TData> ? TData : never;
export type JobReturnValue<T> = T extends JobType<any, infer TReturnValue> ? TReturnValue : never;
export type JobType<TData = any, TReturnValue = void> = {};
export type JobTypes = { [key: string]: JobType<any> };

/** Defines the contract for the queue manager. */
export interface IQueueManager<TJobTypes extends JobTypes> {
    add<T extends keyof TJobTypes>(name: T, data: JobData<TJobTypes[T]>, repeat?: IJobRepeatOptions): Promise<IJob<JobData<TJobTypes[T]>, JobReturnValue<TJobTypes[T]>> | undefined>;
    close<T extends keyof TJobTypes>(name?: T): Promise<void>;
    dispose(): Promise<void>;
    process<T extends keyof TJobTypes>(name: T, callback: WorkerCallback<JobData<TJobTypes[T]>, JobReturnValue<TJobTypes[T]>>): IWorker<JobData<TJobTypes[T]>, JobReturnValue<TJobTypes[T]>> | undefined;
}

/** A helper class responsible for managing multiple queues. The manager will maintain a single instance of each queue as they are referenced. */
export class QueueManager<TJobTypes extends JobTypes> implements IQueueManager<TJobTypes> {
    private readonly queues = new Map<string, IQueue>();
    // A queue can be reopened under the same name while its previous instance drains.
    private readonly closing = new Set<{ name: string, promise: Promise<void> }>();
    private isDisposed = false;

    constructor(
        private readonly queueService: IQueueService,
        private readonly queuePrefix = "") {
    }

    add<T extends keyof TJobTypes>(name: T, data: JobData<TJobTypes[T]>, repeat?: IJobRepeatOptions): Promise<IJob<JobData<TJobTypes[T]>, JobReturnValue<TJobTypes[T]>> | undefined> {
        return !this.isDisposed ? this.getQueue(name).add({ name: name.toString(), data, repeat }) : Promise.resolve(undefined);
    }

    async close<T extends keyof TJobTypes>(name?: T): Promise<void> {
        const queueName = name === undefined ? undefined : this.getQueueName(name);
        const pending: Promise<void>[] = [];
        for (const { name: key, promise } of this.closing) {
            if (queueName === undefined || key === queueName) {
                pending.push(promise);
            }
        }

        if (queueName !== undefined) {
            const queue = this.queues.get(queueName);
            if (queue) {
                pending.push(this.closeQueue(queueName, queue));
            }
        }
        else {
            for (const [key, queue] of Array.from(this.queues)) {
                pending.push(this.closeQueue(key, queue));
            }
        }

        // A failed close must not let callers tear down resources other jobs still need.
        const results = await Promise.allSettled(pending);
        for (const result of results) {
            if (result.status === "rejected") {
                throw result.reason;
            }
        }
    }

    dispose(): Promise<void> {
        this.isDisposed = true;
        return this.close();
    }

    process<T extends keyof TJobTypes>(name: T, callback: WorkerCallback<JobData<TJobTypes[T]>, JobReturnValue<TJobTypes[T]>>): IWorker<JobData<TJobTypes[T]>, JobReturnValue<TJobTypes[T]>> | undefined {
        return !this.isDisposed ? this.getQueue(name).createWorker(callback) : undefined;
    }

    private async closeQueue(name: string, queue: IQueue): Promise<void> {
        this.queues.delete(name);
        const entry = { name, promise: queue.close() };
        this.closing.add(entry);
        try {
            await entry.promise;
        }
        finally {
            this.closing.delete(entry);
        }
    }

    private getQueue(jobName: keyof TJobTypes): IQueue {
        const queueName = this.getQueueName(jobName);
        let queue = this.queues.get(queueName);

        if (!queue) {
            queue = this.queueService.getQueue(queueName);
            this.queues.set(queueName, queue);
        }

        return queue;
    }

    private getQueueName(jobName: keyof TJobTypes): string {
        return this.queuePrefix + String(jobName);
    }
}