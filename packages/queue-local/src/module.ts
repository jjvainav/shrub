import { createConfig, IModule, IModuleConfigurator, IModuleInitializer } from "@shrub/core";
import { 
    IJob, IJobActiveEventArgs, IJobCompletedEventArgs, IJobFailedEventArgs, IJobOptions, IJobProgressEventArgs, IQueue, 
    IQueueConfiguration, IWorker, QueueAdapter, QueueModule, WorkerCallback
} from "@shrub/queue";
import { AsyncQueue } from "@sprig/async-queue";
import { EventEmitter } from "@sprig/event-emitter";
import createId from "@sprig/unique-id";
import { parseExpression } from "cron-parser";

type Mutable<T> = { -readonly[P in keyof T]: T[P] };

export const IQueueLocalConfiguration = createConfig<IQueueLocalConfiguration>();
export interface IQueueLocalConfiguration {
    /** Enables the use of the local job queue. */
    useQueue(options?: IQueueLocalOptions): void;
}

/** Defines options for the local job queue. */
export interface IQueueLocalOptions {
    /** A set of queue name patterns defining the queues the local adapter will handle; if not defined, local job queue will be used for all queues. */
    readonly queueNamePatterns?: string[];
}

interface ILocalJob<TData = any> extends IJob<TData> {
    _isActive: boolean;
    _isCompleted: boolean;
    _isFailed: boolean;
    worker?: ILocalWorker;
}

interface ILocalWorker extends IWorker {
    emitJobProgress(args: IJobProgressEventArgs): void;
}

export class QueueLocalModule implements IModule {
    private readonly adapter = new QueueLocalAdapter([]);

    readonly name = "queue-local";
    readonly dependencies = [QueueModule];

    initialize(init: IModuleInitializer): void {
        init.config(IQueueLocalConfiguration).register(() => ({
            useQueue: options => this.adapter.addQueueNamePatterns(options && options.queueNamePatterns || ["*"])
        }));
    }

    configure({ config }: IModuleConfigurator): void {
        config.get(IQueueConfiguration).useQueue(this.adapter);
    }
}

// Node reduces waits above the signed 32-bit timer limit to one millisecond.
const maxTimerDelay = 2_147_483_647;

function scheduleJob(run: () => void, delay: number) {
    if (delay <= maxTimerDelay || !Number.isFinite(delay)) {
        setTimeout(run, delay);
        return;
    }

    const due = Date.now() + delay;
    const check = () => {
        const remaining = due - Date.now();
        if (remaining > 0) {
            setTimeout(check, Math.min(remaining, maxTimerDelay));
        }
        else {
            run();
        }
    };
    setTimeout(check, maxTimerDelay);
}

export class QueueLocalAdapter extends QueueAdapter {
    private readonly queues = new Map<string, IQueue>();

    protected getQueueInstance(name: string): IQueue {
        let queue = this.queues.get(name);

        if (!queue) {
            const asyncQueue = new AsyncQueue();
            const callbacks: WorkerCallback[] = [];
            let index = 0;

            const getCallback = () => {
                // round robin
                index = index < callbacks.length ? index : 0;
                return callbacks.length ? callbacks[index++] : undefined;
            };

            const pushJob = (job: IJob, onFinished: (returnValue: any) => void, onFailed: (reason: any) => void) => asyncQueue.push(async () => {
                // TODO: how to handle if there are no handlers for the queue?
                const callback = getCallback();
                if (callback) {
                    await callback(job).then(onFinished, onFailed);
                }
            });

            queue = {
                name,
                add: options => {
                    let failed: (reason: any) => void;
                    let finished: (result: any) => void; 
                    const waitUntilFinished = new Promise<any>((resolve, reject) => {
                        failed = reject;
                        finished = resolve;
                    });
                    // a job can fail without anyone waiting for it, and that must not be an unhandled rejection
                    waitUntilFinished.catch(() => {});

                    const job: ILocalJob = {
                        id: options.id || createId(),
                        name: options.name || "",
                        data: options.data || {},
                        _isActive: false,
                        _isCompleted: false,
                        _isFailed: false,
                        get isActive() {
                            return Promise.resolve(this._isActive);  
                        },
                        get isCompleted() {
                            return Promise.resolve(this._isCompleted);  
                        },
                        get isFailed() {
                            return Promise.resolve(this._isFailed);  
                        },
                        progress: 0,
                        updateProgress(progress: number | object) {
                            (<Mutable<ILocalJob>>this).progress = progress;
                            if (this.worker) {
                                this.worker.emitJobProgress({ job: this, progress });
                            }
                            return Promise.resolve();
                        },
                        waitUntilFinished: () => waitUntilFinished
                    };

                    const getDelay = (options: IJobOptions) => {
                        if (options.delay) {
                            return options.delay;
                        }

                        if (options.repeat && options.repeat.cron) {
                            // if we want to execute immediately simply skip returning a delay
                            if (!options.repeat.immediate) {
                                const now = Date.now();
                                const next = parseExpression(options.repeat.cron).next().getTime();
                                return next - now;
                            }
                        }

                        return undefined;
                    };

                    const scheduleNextRun = () => {
                        if (options.repeat && options.repeat.cron) {
                            queue!.add({
                                name: options.name,
                                data: options.data,
                                delay: getDelay({ repeat: { cron: options.repeat.cron } }),
                                // make sure immediate is not set
                                repeat: { cron: options.repeat.cron }
                            });
                        }
                    };

                    const onFailed = (reason: any) => {
                        failed(reason);
                        scheduleNextRun();
                    };
                    const onFinished = (returnValue: any) => {
                        finished(returnValue);
                        scheduleNextRun();
                    };

                    const delay = getDelay(options);
                    if (delay !== undefined) {
                        scheduleJob(() => pushJob(job, onFinished, onFailed), delay);
                    }
                    else {
                        pushJob(job, onFinished, onFailed);
                    }

                    return Promise.resolve(job);
                },
                close: () => {
                    this.queues.delete(name);
                    return new Promise(resolve => {
                        if (asyncQueue.isIdle) {
                            callbacks.length = 0;
                            resolve();
                        }
                        else {
                            asyncQueue.onIdle.once(() => {
                                callbacks.length = 0;
                                resolve();
                            });
                        }
                    });
                },
                // TODO: need to support concurrent job processing
                createWorker: optionsOrCallback => {
                    const jobActive = new EventEmitter<IJobActiveEventArgs>();
                    const jobCompleted = new EventEmitter<IJobCompletedEventArgs>();
                    const jobFailed = new EventEmitter<IJobFailedEventArgs>();
                    const jobProgress = new EventEmitter<IJobProgressEventArgs>();
                    const options = this.getWorkerOptions(optionsOrCallback);
                    const callback = <WorkerCallback>(async (job: ILocalJob) => {
                        job._isActive = true;
                        job.worker = worker;
                        jobActive.emit({ job });

                        try {
                            const returnValue = await options.callback(job);
                            job._isActive = false;
                            job._isCompleted = true;
                            jobCompleted.emit({ job, returnValue });
                            return returnValue;
                        }
                        catch (error: any) {
                            job._isActive = false;
                            job._isFailed = true;
                            jobFailed.emit({ job, error });
                            throw error;
                        }
                    });
                    callbacks.push(callback);
                    const worker: ILocalWorker = {
                        get onJobActive() {
                            return jobActive.event;
                        },
                        get onJobCompleted() {
                            return jobCompleted.event;
                        },
                        get onJobFailed() {
                            return jobFailed.event;
                        },
                        get onJobProgress() {
                            return jobProgress.event;
                        },
                        close: () => {
                            for (let i = 0; i < callbacks.length; i++) {
                                if (callbacks[i] === callback) {
                                    callbacks.splice(i, 1);
                                    if (i < index) {
                                        index--;
                                    }
                                    break;
                                }
                            }

                            return Promise.resolve();
                        },
                        emitJobProgress: args => jobProgress.emit(args),
                        waitUntilReady: () => Promise.resolve()
                    };

                    return worker;
                },
                waitUntilReady: () => Promise.resolve()
            };

            this.queues.set(name, queue);
        }

        return queue;
    }
}