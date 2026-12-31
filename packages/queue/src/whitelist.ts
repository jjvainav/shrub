/** 
 * A utility to validate if a queue name matches the specified pattern. 
 * Currently, queue name patterns only support wildcard (*), which matches any text without a line break.
 */
export function isQueueNameMatch(queueNamePattern: string, queueName: string): boolean {
    const [first, ...middle] = queueNamePattern.split("*");
    const last = middle.pop();
    if (last === undefined) {
        return queueName === queueNamePattern;
    }

    const lastStart = queueName.length - last.length;
    if (!queueName.startsWith(first) || !queueName.endsWith(last)) {
        return false;
    }

    let position = first.length;
    for (const text of middle) {
        // the first place the text is found leaves the most room for the rest, so no other place needs to be tried
        const index = queueName.indexOf(text, position);
        if (index === -1 || hasLineBreak(queueName.slice(position, index))) {
            return false;
        }

        position = index + text.length;
    }

    return position <= lastStart && !hasLineBreak(queueName.slice(position, lastStart));
}

/** Returns true if the provided queue name is a pattern containing one or more wildcards. */
export function isQueueNamePattern(queueName: string): boolean {
    for (let i = 0; i < queueName.length; i++) {
        if (queueName[i] === "*") {
            return true;
        }
    }

    return false;
}

function hasLineBreak(text: string): boolean {
    return /[\n\r\u2028\u2029]/.test(text);
}

/** Utlity class for managing and matching a set of queue names and patterns for queue adapters. */
export class QueueAdapterWhitelist {
    private readonly patterns: string[] = [];
    private readonly queues = new Set<string>();
    private allowAll = false;

    constructor(queueNamePatterns: string[]) {
        queueNamePatterns.forEach(pattern => this.add(pattern));
    }

    add(queueNamePattern: string): void {
        //note: this will only add the pattern if it is not already covered by another pattern/channel

        if (!this.allowAll) {
            queueNamePattern = this.normalizePattern(queueNamePattern);
            if (isQueueNamePattern(queueNamePattern)) {
                if (queueNamePattern === "*") {
                    this.allowAll = true;
                    this.patterns.splice(0);
                    this.queues.clear();
                }

                if (!this.isQueueSupported(queueNamePattern)) {
                    this.patterns.push(queueNamePattern);
                }
            }
            else if (!this.isQueueSupported(queueNamePattern)) {
                this.queues.add(queueNamePattern);
            }
        }
    }

    isQueueSupported(queueName: string): boolean {
        if (this.allowAll || this.queues.has(queueName)) {
            return true;
        }

        for (const pattern of this.patterns) {
            if (isQueueNameMatch(pattern, queueName)) {
                return true;
            }
        }

        return false;
    }

    private normalizePattern(queueNamePattern: string): string {
        queueNamePattern = queueNamePattern.trim();
        while (queueNamePattern.indexOf("**") > -1) {
            queueNamePattern = queueNamePattern.replace("**", "*");
        }

        return queueNamePattern;
    }
}