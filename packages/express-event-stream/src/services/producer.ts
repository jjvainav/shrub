import { createService, Singleton } from "@shrub/core";
import { ILogger } from "@shrub/logging";
import { ChannelWhitelist, IMessage, IMessageChannelProducer, IMessageDetails, isChannelNameMatch, isChannelNamePattern } from "@shrub/messaging";
import { ISpan } from "@shrub/tracing";
import { EventEmitter, IEvent } from "@sprig/event-emitter";
import createId from "@sprig/unique-id";
import { Request, Response } from "express";
import { finished } from "stream";

/** @internal Manages event-stream producers for the module. */
export interface IEventStreamProducerService {
    /** Gets a channel producer with the specified channel name. */
    getMessageChannelProducer(channelName: string): IMessageChannelProducer | undefined;
    /** Gets whether or not a channel with the specified name is supported by the service. */
    isChannelSupported(channelName: string): boolean;
    /** Opens an event-stream for a consumer given the consumer's request and a channel name pattern. */
    openStream(channelNamePattern: string, subscriptionId: string, req: Request, res: Response, filter?: IEventStreamMessageFilter): IEventStreamConsumerConnection;
    /** Adds the specified channel name pattern to the list of supported channel names; if no channels are whitelisted then all channels will be supported. */
    whitelistChannel(channelNamePattern: string): void;
}

/** @internal Represents an event-stream connection for a consumer. */
export interface IEventStreamConsumerConnection {
    readonly onClose: IEvent;
}

/** @internal An envelope for a message that is sent over a stream to a consumer. */
export interface IMessageEnvelope {
    readonly ch: string;
    readonly msg: IMessage;
}

/** 
 * Decides which messages the consumers of an endpoint get; a message is only sent to them when the filter returns true.
 * The filter is asked once per message, however many consumers there are. If it throws, or returns anything other than
 * true or false, the message is not sent to them and the error is logged. When consumers share a subscription id, a
 * message is sent to one of those that accept it.
 */
export interface IEventStreamMessageFilter {
    (message: IMessage): boolean;
}

interface IEventStream {
    readonly id: number;
    readonly subscriptionId: string;
    readonly filter?: IEventStreamMessageFilter;
    close(): void;
    send(envelope: IMessageEnvelope): void;
}

/** 
 * Calls back once, when the response or its connection closes, even if that has already happened. 
 * A response waiting behind another on its connection doesn't close, so the connection is watched too.
 */
function onceClosed(req: Request, res: Response, callback: () => void): void {
    let isClosed = false;
    const stopWatching = [req.socket, res].map(source => finished(source, () => {
        if (!isClosed) {
            isClosed = true;
            stopWatching.forEach(stop => stop());
            callback();
        }
    }));
}

/** @internal */
export const IEventStreamProducerService = createService<IEventStreamProducerService>("express-event-stream-producer-service");

/** @internal */
@Singleton
export class EventStreamProducerService implements IEventStreamProducerService {
    private readonly patterns = new Map<number, [string, IEventStream]>();
    private readonly streams = new Map<string, Map<number, IEventStream>>();
    private readonly whitelist = new ChannelWhitelist();
    private nextId = 1;

    constructor(@ILogger private readonly logger: ILogger) {
    }

    getMessageChannelProducer(channelName: string): IMessageChannelProducer | undefined {
        return this.whitelist.isChannelSupported(channelName) 
            ? { send: async message => this.sendMessage(channelName, message) }
            : undefined;
    }

    isChannelSupported(channelName: string): boolean {
        return this.whitelist.isChannelSupported(channelName);
    }

    openStream(channelNamePattern: string, subscriptionId: string, req: Request, res: Response, filter?: IEventStreamMessageFilter): IEventStreamConsumerConnection {
        res.status(200).set({
            "connection": "keep-alive",
            "content-type": "text/event-stream"
        });

        const span = <ISpan | undefined>(<any>req.context).span;
        const stream = this.registerStream(channelNamePattern, subscriptionId, res, filter);
        const close = new EventEmitter("event-stream-close");

        req.socket.setKeepAlive(true);
        req.socket.setNoDelay(true);
        req.socket.setTimeout(0);
        onceClosed(req, res, () => {
            stream.close();
            if (span) {
                span.logInfo({
                    name: "event-stream-consumer-disconnected",
                    channel: channelNamePattern,
                    subscriptionId
                });
            }
            
            close.emit();
        });

        if (span) {
            span.logInfo({
                name: "event-stream-consumer-connected",
                channel: channelNamePattern,
                subscriptionId
            });
        }

        res.write(":go\n\n");

        return { onClose: close.event };
    }

    whitelistChannel(channelNamePattern: string): void {
        this.whitelist.add(channelNamePattern);
    }

    private sendMessage(channelName: string, details: IMessageDetails): void {
        const message: IMessage = {
            id: createId(),
            metadata: details.metadata || {},
            data: details.data
        };
        const subscriptions = new Map<string, IEventStream[]>();
        const acceptedByFilter = new Map<IEventStreamMessageFilter, boolean>();
        const isAcceptedBy = (filter: IEventStreamMessageFilter) => {
            const isAccepted = acceptedByFilter.get(filter) ?? this.invokeFilter(filter, channelName, message);
            acceptedByFilter.set(filter, isAccepted);
            return isAccepted;
        };
        const addIfAccepted = (stream: IEventStream) => {
            if (stream.filter && !isAcceptedBy(stream.filter)) {
                return;
            }

            const streams = subscriptions.get(stream.subscriptionId) || [];
            subscriptions.set(stream.subscriptionId, streams);
            streams.push(stream);
        };

        const items = this.streams.get(channelName);
        if (items) {
            for (const stream of items.values()) {
                addIfAccepted(stream);
            }
        }

        for (const item of this.patterns.values()) {
            if (isChannelNameMatch(item[0], channelName)) {
                addIfAccepted(item[1]);
            }
        }

        // send the channel name to the subscriber in case they are subscribing using a pattern
        const envelope: IMessageEnvelope = { msg: message, ch: channelName };
        for (const item of subscriptions.values()) {
            if (item.length === 1) {
                item[0].send(envelope);
                continue;
            }

            const stream = item[Math.floor(Math.random() * item.length)];
            stream.send(envelope);
        }
    }

    private invokeFilter(filter: IEventStreamMessageFilter, channelName: string, message: IMessage): boolean {
        try {
            const isAccepted: unknown = filter(message);
            if (typeof isAccepted !== "boolean") {
                throw new Error(`Expected the filter to return true or false, but the type it returned was ${typeof isAccepted}.`);
            }

            return isAccepted;
        }
        catch (error) {
            this.logger.logError({
                name: "event-stream-filter-error",
                channel: channelName,
                filter: filter.name || undefined,
                messageId: message.id,
                "error.message": error instanceof Error ? error.message : String(error),
                "error.stack": error instanceof Error ? error.stack : undefined
            });

            return false;
        }
    }

    private registerStream(channelNamePattern: string, subscriptionId: string, res: Response, filter?: IEventStreamMessageFilter): IEventStream {
        const send = (envelope: IMessageEnvelope) => {
            res.write(`data: ${JSON.stringify(envelope)}\n\n`);
        };

        if (isChannelNamePattern(channelNamePattern)) {
            const id = this.nextId++;
            const stream: IEventStream = { id, subscriptionId, filter, send, close: () => this.patterns.delete(id) };
            this.patterns.set(id, [channelNamePattern, stream]);
            return stream;
        }
        
        let items = this.streams.get(channelNamePattern);
        if (!items) {
            items = new Map<number, IEventStream>();
            this.streams.set(channelNamePattern, items);
        }

        const id = this.nextId++;
        const stream: IEventStream = {
            id,
            subscriptionId,
            filter,
            send,
            close: () => {
                const items = this.streams.get(channelNamePattern);

                if (items && items.delete(id) && items.size === 0) {
                    this.streams.delete(channelNamePattern);
                }
            }
        };

        items.set(stream.id, stream);

        return stream;
    }
}