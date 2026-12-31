/** 
 * A utility to validate if a channel name matches the specified channel name pattern. 
 * Currently, channel name patterns only support wildcard (*), which matches any text without a line break.
 */
export function isChannelNameMatch(channelNamePattern: string, channelName: string): boolean {
    const [first, ...middle] = channelNamePattern.split("*");
    const last = middle.pop();
    if (last === undefined) {
        return channelName === channelNamePattern;
    }

    const lastStart = channelName.length - last.length;
    if (!channelName.startsWith(first) || !channelName.endsWith(last)) {
        return false;
    }

    let position = first.length;
    for (const text of middle) {
        // the first place the text is found leaves the most room for the rest, so no other place needs to be tried
        const index = channelName.indexOf(text, position);
        if (index === -1 || hasLineBreak(channelName.slice(position, index))) {
            return false;
        }

        position = index + text.length;
    }

    return position <= lastStart && !hasLineBreak(channelName.slice(position, lastStart));
}

/** Returns true if the provided channel name is a pattern containing one or more wildcards. */
export function isChannelNamePattern(channelName: string): boolean {
    for (let i = 0; i < channelName.length; i++) {
        if (channelName[i] === "*") {
            return true;
        }
    }

    return false;
}

function hasLineBreak(text: string): boolean {
    return /[\n\r\u2028\u2029]/.test(text);
}

/** Utlity class for managing and matching a set of channel names and patterns. */
export class ChannelWhitelist {
    private readonly patterns: string[] = [];
    private readonly channels = new Set<string>();
    private allowAll = false;

    add(channelNamePattern: string): void {
        //note: this will only add the pattern if it is not already covered by another pattern/channel

        if (!this.allowAll) {
            channelNamePattern = this.normalizePattern(channelNamePattern);
            if (isChannelNamePattern(channelNamePattern)) {
                if (channelNamePattern === "*") {
                    this.allowAll = true;
                    this.patterns.splice(0);
                    this.channels.clear();
                }

                if (!this.isChannelSupported(channelNamePattern)) {
                    this.patterns.push(channelNamePattern);
                }
            }
            else if (!this.isChannelSupported(channelNamePattern)) {
                this.channels.add(channelNamePattern);
            }
        }
    }

    isChannelSupported(channelName: string): boolean {
        if (this.allowAll || this.channels.has(channelName)) {
            return true;
        }

        for (const pattern of this.patterns) {
            if (isChannelNameMatch(pattern, channelName)) {
                return true;
            }
        }

        return false;
    }

    private normalizePattern(channelNamePattern: string): string {
        channelNamePattern = channelNamePattern.trim();
        while (channelNamePattern.indexOf("**") > -1) {
            channelNamePattern = channelNamePattern.replace("**", "*");
        }

        return channelNamePattern;
    }
}