# @shrub/core

[Shrub](https://github.com/jjvainav/shrub) is a simple framework for building modular server-side applications and front-end components. The Core package provides the API for defining and loading modules, and for registering and injecting services.

```bash
npm install @shrub/core
```

Injecting a service uses a parameter decorator, so turn on `experimentalDecorators` in your `tsconfig.json`.

## Creating a Module

A module can be defined as a class that implements the IModule interface or as a JSON object that satisfies the IModule interface.

```typescript
import { IModule } from "@shrub/core";

export class FooModule implements IModule {
    readonly name = "foo";
}
```

```typescript
import { IModule } from "@shrub/core";

const fooModule: IModule = {
    name: "foo"
};
```

There are a few methods a module can define that allow it to configure functionality provided by the module and each method is invoked in the following order.

### 1. `initialize(init: IModuleInitializer): void`

Allows a module the ability to perform pre-initialization that needs to happen before any modules or services are configured. Such tasks include binding settings or registering a configuration interface that is exposed to other modules.

### 2. `configureServices(registration: IServiceRegistration): void`

Register services with a service collection. See [Services](#services).

### 3. `configure(configurator: IModuleConfigurator): void | Promise<void>`

Allows a module to perform additional configuration, such as configure a dependency module. This method supports async operations which can be useful if data needs to be fetched from a remote service during configuration.

A module can also define `dispose(services: IServiceCollection): void | Promise<void>` to clean up. It gets invoked when the loaded modules are disposed.

## Dependencies

Module dependencies are specified by defining a `dependencies` property on a module and lifecycle methods get invoked on the dependency before they are invoked on the dependent.

```typescript
import { IModule } from "@shrub/core";

export class BarModule implements IModule {
    readonly name = "bar";
}

export class FooModule implements IModule {
    readonly name = "foo";
    readonly dependencies = [BarModule];
}
```

## Services

A service is an interface and a key with the same name. The key is created with `createService` and is used to register the service, to get it from a service collection, and as a decorator to inject it into a constructor.

```typescript
import { createService, IModule, IModuleConfigurator, IServiceRegistration, Singleton, Transient } from "@shrub/core";

export const IClock = createService<IClock>("clock");
export interface IClock {
    now(): Date;
}

export const IReportService = createService<IReportService>("report-service");
export interface IReportService {
    createTitle(): string;
}

@Singleton
export class SystemClock implements IClock {
    now(): Date {
        return new Date();
    }
}

@Transient
export class ReportService implements IReportService {
    constructor(@IClock private readonly clock: IClock) {
    }

    createTitle(): string {
        return `Report for ${this.clock.now().toDateString()}`;
    }
}

export class ReportModule implements IModule {
    readonly name = "report";

    configureServices(registration: IServiceRegistration): void {
        registration.register(IClock, SystemClock);
        registration.register(IReportService, ReportService);
    }

    configure({ services }: IModuleConfigurator): void {
        console.log(services.get(IReportService).createTitle());
    }
}
```

The class decorator says how long an instance lives:

- `@Singleton`: one instance is shared by the whole app.
- `@Scoped`: one instance is shared within a scope, such as a single request in an Express app.
- `@Transient`: a new instance is created each time the service is requested.

A class without one of these decorators is registered with `registerSingleton`, `registerScoped` or `registerTransient` instead.

## Configuration

A module can let other modules configure it when they load. It defines a configuration with `createConfig` and registers it from `initialize`, and a module that depends on it gets that configuration from `configure`.

```typescript
import { createConfig, IModule, IModuleConfigurator, IModuleInitializer } from "@shrub/core";

export interface IWidget {
    readonly title: string;
}

export const IBarModuleConfiguration = createConfig<IBarModuleConfiguration>();
export interface IBarModuleConfiguration {
    registerWidget(widget: IWidget): void;
}

export class BarModule implements IModule {
    private readonly widgets: IWidget[] = [];

    readonly name = "bar";

    initialize({ config }: IModuleInitializer): void {
        config(IBarModuleConfiguration).register(() => ({
            registerWidget: widget => this.widgets.push(widget)
        }));
    }
}

export class FooModule implements IModule {
    readonly name = "foo";
    readonly dependencies = [BarModule];

    configure({ config }: IModuleConfigurator): void {
        config.get(IBarModuleConfiguration).registerWidget({ title: "Foo" });
    }
}
```

## Settings and Options

While Configuration is a way for one module to configure another at load time, Settings are a way to provide values externally, such as from a config file.

Module Settings are provided as a simple object keyed by a module's name; for example, the below is an example settings object that defines settings for the 'foo' module:

```typescript
const settings = {
    foo: {
        value: "Hello!"
    }
};
```

A module can access these settings directly from the `configure` method:

```typescript
import { IModule, IModuleConfigurator } from "@shrub/core";

export class FooModule implements IModule {
    readonly name = "foo";

    configure({ settings }: IModuleConfigurator): void {
        console.log(settings.value);
    }
}
```

Sometimes it's useful to pass settings to service instances and this can be done via Service Options.

```typescript
import { createOptions, createService, IModule, IModuleInitializer, IServiceRegistration } from "@shrub/core";

export const IFooOptions = createOptions<IFooOptions>("foo-options");
export interface IFooOptions {
    readonly value: string;
}

export const IFooService = createService<IFooService>("foo-service");
export interface IFooService {
    getValue(): string;
}

export class FooModule implements IModule {
    readonly name = "foo";

    initialize({ settings }: IModuleInitializer): void {
        settings.bindToOptions(IFooOptions);
    }

    configureServices(registration: IServiceRegistration): void {
        registration.registerTransient(IFooService, FooService);
    }
}

export class FooService implements IFooService {
    constructor(@IFooOptions private readonly options: IFooOptions) {
    }

    getValue(): string {
        return this.options.value;
    }
}
```

## Loading Modules

Modules are loaded using the `ModuleLoader` class by simply invoking `ModuleLoader.load`.

```typescript
import { ModuleLoader } from "@shrub/core";

async function start(): Promise<void> {
    const modules = await ModuleLoader.load([
        FooModule,
        BarModule
    ]);

    const foo = modules.services.get(IFooService);
}
```

The result gives access to the registered services, and its `dispose` method disposes the loaded modules.

Note: If a module has any dependencies not specified when calling `ModuleLoader.load` those dependencies will automatically get loaded.

If you want a little more control the module loader provides additional methods for configuring the service collection or settings.

```typescript
import { ModuleLoader } from "@shrub/core";

async function start(): Promise<void> {
    await ModuleLoader
        .useModules([
            FooModule,
            BarModule
        ])
        .useSettings({
            foo: { value: "Hello!" }
        })
        .load();
}
```
