import { createConfig, IModule, IModuleConfigurator, IModuleInitializer, IOptionsService } from "@shrub/core";
import { ExpressModule, IExpressConfiguration } from "@shrub/express";
import { ExpressCookiesModule } from "@shrub/express-cookies";
import { ICookieSessionOptions } from "./cookie-session";
import { cookieSession } from "./middleware";

export const IExpressSessionConfiguration = createConfig<IExpressSessionConfiguration>();
export interface IExpressSessionConfiguration {
    /** 
     * Enables cookie sessions. Without this call the request context has no session and no session cookie is read.
     * If options are not provided they come from the settings.
     * When a session can't be saved, the response is sent without the session cookie, and the reason is reported with
     * process.emitWarning. Saving it needs https, unless `secure` is false, and the `keys` of `express-cookies`, unless
     * `signed` is false. An app behind a proxy that handles https calls app.set("trust proxy", 1).
     */
    useCookieSession(options?: ICookieSessionOptions): void;
}

export class ExpressSessionModule implements IModule {
    private isEnabled = false;
    private options?: ICookieSessionOptions;

    readonly name = "express-session";
    readonly dependencies = [
        ExpressCookiesModule,
        ExpressModule
    ];

    initialize({ config, settings }: IModuleInitializer): void {
        settings.bindToOptions(ICookieSessionOptions);
        config(IExpressSessionConfiguration).register(() => ({
            useCookieSession: options => {
                this.isEnabled = true;
                this.options = options;
            }
        }));
    }

    configure({ config, next, services }: IModuleConfigurator): Promise<void> {
        config.get(IExpressConfiguration).use((req, res, next) => {
            if (!this.isEnabled) {
                return next();
            }

            cookieSession(this.options || {})(req, res, next);
        });

        // invoke next to allow modules downstream the ability to configure the cookie session middleware
        return next().then(() => {
            this.options = this.options || services.get(IOptionsService).getOptions(ICookieSessionOptions);
        });
    }
}