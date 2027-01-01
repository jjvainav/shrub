import { createService, Transient } from "@shrub/core";
import { NextFunction, Request, Response } from "express";
import { PathParams } from "express-serve-static-core";
import { PassThrough } from "stream";
import { IExpressApplication } from "./app";
import { controller, Constructor, ControllerRequestHandler } from "./controller";
import { toError } from "./utils";

export type ControllerInvokerConstructor<T> = { new(options: IControllerInvokerOptions): T };
export type ControllerErrorRequestHandler = (err: any, req: Request, res: Response, next: NextFunction, retry: Function, retryCount: number) => void | Promise<void>;

/** Defines options for a controller invoker. */
export interface IControllerInvokerOptions {
    readonly app: IExpressApplication;
    readonly handler?: ControllerRequestHandler;
    readonly prepare?: ControllerRequestHandler;
    readonly error?: ControllerErrorRequestHandler;
}

/** 
 * Defines options when creating a new controller invoker. 
 * An error from handler, prepare, the application middleware or the controller goes to the error callback, or rejects the invoked action when there is none.
 * Only the first error from each counts. When it comes after 'next' was invoked, it rejects the invoked action without a retry, unless the action has already completed.
 */
export interface ICreateControllerInvokerOptions {
    /** A handler that gets invoked prior to invoking the action but after any pre-configured application middleware. */
    readonly handler?: ControllerRequestHandler;
    /** A handler that gets invoked prior to invoking any middleware and is useful for pre-handling a request/response. */
    readonly prepare?: ControllerRequestHandler;
    /** 
     * A callback that will get called when a request generates an error and allows the ability to retry a request. 
     * It has to invoke 'retry' or 'next' or send a response, otherwise the invoked action never completes.
     * The action rejects with the error given to 'next', or with the request's error when none is given. If this throws or rejects, the action rejects with that error.
     * Note: when retrying a request there is no need to invoke 'next'; the retry attempt will rebuild the request/response and invoke the request pipeline again.
     */
    readonly error?: ControllerErrorRequestHandler;
}

/** A service for creating controller invokers. */
export interface IControllerInvokerService {
    createControllerInvoker<T>(ctor: ControllerInvokerConstructor<T>, options?: ICreateControllerInvokerOptions): T;
}

/** Defines options for invoking a controller action. */
export interface IControllerRequestOptions<TController> {
    readonly controller: Constructor<TController>;
    readonly method: "GET" | "PATCH" | "POST" | "PUT" | "DELETE";
    readonly path: PathParams;
    readonly body?: any;
}

/** Defines the response from invoking a controller action. */
export interface IControllerResponse {
    readonly status: number;
    readonly data: any;
    getHeader(name: string): number | string | string[] | undefined;
}

export const IControllerInvokerService = createService<IControllerInvokerService>("controller-invoker-service");

/** A class that is responsible for exposing and invoking controller actions. */
export abstract class ControllerInvoker {
    private readonly handler: ControllerRequestHandler;
    private readonly prepare: ControllerRequestHandler;

    constructor(private readonly options: IControllerInvokerOptions) {
        this.handler = !options.handler ? (_, __, next) => next() : options.handler;
        this.prepare = !options.prepare ? (_, __, next) => next() : options.prepare;
    }

    /** Invokes an express request handler directly which represents a single controller action and returns a result. */
    protected invokeAction<TController>(options: IControllerRequestOptions<TController>): Promise<IControllerResponse> {
        const router = controller(options.controller);
        return new Promise((resolve, reject) => {
            let retryCount = 0;

            const handleError = async (err: Error, req: Request, res: Response) => {
                if (!this.options.error) {
                    return reject(err);
                }

                // there doesn't seem to be a good way to retry a request so call invokeAction to rebuild request/response and try again
                const retry = () => {
                    retryCount++;
                    invokeAction();
                };

                try {
                    await this.options.error(err, req, res, nextErr => reject(nextErr ? toError(nextErr, "The error function") : err), retry, retryCount);
                }
                catch (thrown) {
                    reject(toError(thrown, "The error function"));
                }
            };

            const invokeAction = () => {
                // create the express Request object to pass down the request chain
                const req = this.createExpressRequest(options);
                // create the express Response object that will resolve the Promise when the response has ended (i.e. when res.end is inovked)
                const res = this.createExpressResponse(resolve);

                const invokeHandler = async (handler: ControllerRequestHandler, whatFailed: string, invokeNext: () => void) => {
                    let hasFailed = false;
                    let hasInvokedNext = false;

                    const fail = (value: unknown) => {
                        if (!hasFailed) {
                            hasFailed = true;
                            const err = toError(value, whatFailed);

                            // once the request has moved on a retry could run the action twice, so don't offer one
                            if (hasInvokedNext) {
                                reject(err);
                            }
                            else {
                                handleError(err, req, res);
                            }
                        }
                    };

                    const next = (err?: any): void => {
                        if (err) {
                            fail(err);
                        }
                        else if (!hasFailed && !hasInvokedNext) {
                            hasInvokedNext = true;
                            invokeNext();
                        }
                    };

                    try {
                        await handler(req, res, next);
                    }
                    catch (err) {
                        fail(err);
                    }
                };

                // each step runs inside the 'next' of the one before, so the controller sees an async context that prepare or handler wraps around 'next'
                invokeHandler(this.prepare, "The prepare function", () =>
                    invokeHandler(this.options.app, "The application", () =>
                        invokeHandler(this.handler, "The handler function", () =>
                            // the router handles invoking the controller and if next is invoked without an error assume a 404
                            invokeHandler(router, "The controller", () =>
                                handleError(new Error(`Path ${options.path} not found.`), req, res)))));
            };

            invokeAction();
        });
    }

    private createExpressRequest<TController>(options: IControllerRequestOptions<TController>): Request {
        return <Request><unknown>{
            headers: {},
            method: options.method,
            body: options.body,
            url: options.path
        };
    }

    private createExpressResponse(callback: (response: IControllerResponse) => void): Response {
        let stream: PassThrough;
        let headers: any = {};
        let status = 200;

        return <Response>{
            get statusCode() {
                return status;
            },
            set statusCode(s) {
                this.status(s);
            },
            end: function (data: any, encoding: BufferEncoding, cb?: (() => void)): void {
                if (stream) {
                    // do not invoke the callback if there is a stream, it is invoked the first time write is called so instead end the stream
                    stream.end(data, encoding, cb);
                }
                else {
                    callback({ 
                        status, 
                        data,
                        getHeader: name => this.getHeader(name)
                    });
                
                    if (cb) {
                        cb();
                    }
                }
            },
            getHeader: name => headers[name],
            json: function (data): Response {
                return this.send(data);
            },
            send: function (data): Response {
                this.end(data);
                return this;
            },
            sendStatus: function (s): Response {
                status = s;
                return this.send();
            },
            setHeader: function (name: string, value: any): void {
                headers[name] = value;
            },
            status: function (s): Response {
                status = s;
                return this;
            },
            write: function (data: any, _: BufferEncoding, cb?: ((error: Error | null | undefined) => void)): void {
                if (!stream) {
                    stream = new PassThrough();
                    // the caller is expecting to receive a Readable stream
                    callback({ 
                        status, 
                        data: stream,
                        getHeader: name => this.getHeader(name)
                    });
                }

                stream.write(data, cb);
            },
        };
    }
}

/** @internal */
@Transient
export class ControllerInvokerService implements IControllerInvokerService {
    constructor(@IExpressApplication private readonly app: IExpressApplication) {
    }

    createControllerInvoker<T>(ctor: ControllerInvokerConstructor<T>, options?: ICreateControllerInvokerOptions): T {
        return new ctor({ 
            app: this.app, 
            handler: options && options.handler, 
            prepare: options && options.prepare,
            error: options && options.error
        });
    }
}