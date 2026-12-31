# @shrub/react

Runs a [React](https://react.dev) app made of [shrub](https://github.com/jjvainav/shrub) modules. One module renders the app, and its components can use the services of every module.

Use it when a React app is growing into several parts that share services. If you are new to shrub, start with [the core guide](https://github.com/jjvainav/shrub/blob/master/packages/core/README.md).

```bash
npm install --save-exact @shrub/core @shrub/react react@19 react-dom@19
```

It works in the browser, and rendering on the server isn't supported. The examples are TypeScript with JSX, and need `@types/react`, `@types/react-dom` and the `experimentalDecorators` option.

## Render an app that uses a service

One module renders the app, and `useService` gives a component a service.

```tsx
import { createService, ModuleLoader, Singleton, type IModule, type IModuleConfigurator, type IServiceRegistration } from "@shrub/core";
import { IReactConfiguration, ReactModule, useService } from "@shrub/react";
import { useState } from "react";

const ICounterService = createService<ICounterService>("counter-service");
interface ICounterService {
    increment(): number;
}

@Singleton
class CounterService implements ICounterService {
    private count = 0;

    increment(): number {
        return ++this.count;
    }
}

function Counter() {
    const counter = useService(ICounterService);
    const [count, setCount] = useState(0);

    return <button onClick={() => setCount(counter.increment())}>Clicked {count} times</button>;
}

class CounterModule implements IModule {
    readonly name = "counter";
    readonly dependencies = [ReactModule];

    configureServices(registration: IServiceRegistration): void {
        registration.register(ICounterService, CounterService);
    }

    configure({ config }: IModuleConfigurator): void {
        config.get(IReactConfiguration).render(<Counter />);
    }
}

ModuleLoader.load([CounterModule]);
```

The page needs an element with the id `root` for the app to render into:

```html
<div id="root"></div>
```

Only one app can be rendered. It appears once every module has been configured, and loading fails when no module rendered one. Use the packages made for React with it, such as [@shrub/react-router](https://github.com/jjvainav/shrub/tree/master/packages/react-router), which lets each module add its own pages.

## Follow a value as it changes

`useObservableValue` renders a component again each time a value changes, so several components can show what one service holds. It takes any object with a `value` and an `onChanged` function. This service makes one with `EventEmitter` from `@sprig/event-emitter`:

```bash
npm install @sprig/event-emitter
```

```tsx
import { createService, ModuleLoader, Singleton, type IModule, type IModuleConfigurator, type IServiceRegistration } from "@shrub/core";
import { IReactConfiguration, ReactModule, useObservableValue, useService, type IObservableValue } from "@shrub/react";
import { EventEmitter } from "@sprig/event-emitter";

const ICounterService = createService<ICounterService>("counter-service");
interface ICounterService extends IObservableValue<number> {
    increment(): void;
}

@Singleton
class CounterService implements ICounterService {
    private readonly changed = new EventEmitter("counter-changed");

    readonly onChanged = this.changed.event;
    value = 0;

    increment(): void {
        this.value++;
        this.changed.emit();
    }
}

function AddButton() {
    const counter = useService(ICounterService);
    return <button onClick={() => counter.increment()}>Add one</button>;
}

function Count() {
    return <p>The count is {useObservableValue(useService(ICounterService))}</p>;
}

class CounterModule implements IModule {
    readonly name = "counter";
    readonly dependencies = [ReactModule];

    configureServices(registration: IServiceRegistration): void {
        registration.register(ICounterService, CounterService);
    }

    configure({ config }: IModuleConfigurator): void {
        config.get(IReactConfiguration).render(<><AddButton /><Count /></>);
    }
}

ModuleLoader.load([CounterModule]);
```

When the value is an object or an array, change it by setting a new one. React doesn't render again for a change inside the same one.

## Settings

Settings for this module go under the name `react`:

| Setting | What it does |
| --- | --- |
| `el` | The id of the element to render into, with or without `#`. The default is `root`. |

In the examples above, this last line renders into an element with the id `main` instead:

```typescript
ModuleLoader.load({
    modules: [CounterModule],
    settings: { react: { el: "main" } }
});
```
