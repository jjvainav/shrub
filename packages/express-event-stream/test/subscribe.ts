import { IExpressApplication } from "@shrub/express";
import { json } from "stream/consumers";
import request from "supertest";

/** Subscribes to a channel at the '/bind' endpoint and closes the event-stream if it opens. */
export async function subscribe(app: IExpressApplication, channel: string): Promise<request.Response> {
    return request(app)
        .get("/bind")
        .query({ channel, subscriptionId: "1" })
        .buffer(true)
        .parse((res, callback) => {
            if (res.statusCode === 200) {
                callback(null, undefined);
                (<any>res).destroy();
            }
            else {
                json(<any>res).then(body => callback(null, body), err => callback(err, undefined));
            }
        });
}
