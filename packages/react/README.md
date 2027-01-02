# @shrub/react

Runs a [React](https://react.dev) app made of [shrub](https://github.com/jjvainav/shrub) modules. One module renders the app, and its components can use the services of every module.

Use it when a React app is growing into several parts that share services. If you are new to shrub, start with [the core guide](https://github.com/jjvainav/shrub/blob/master/packages/core/README.md).

```bash
npm init -y
npm install --save-exact @shrub/core @shrub/react react@19 react-dom@19
npm install --save-dev esbuild typescript @types/react@19 @types/react-dom@19
```

Your app installs React itself, as above, and shrub uses that copy. Any React 19 release works. The app runs in the browser, and rendering on the server isn't supported.

Add a `tsconfig.json`:

```json
{
    "compilerOptions": {
        "experimentalDecorators": true,
        "jsx": "react-jsx",
        "module": "esnext",
        "moduleResolution": "bundler",
        "noEmit": true,
        "strict": true,
        "target": "es2022"
    },
    "include": ["src"]
}
```

## Render an app that uses a service

One module renders the app, and `useService` gives a component a service. Put this in `src/main.tsx`:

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

The page needs an element with the id `root` for the app to render into. Add `public/index.html`:

```html
<!DOCTYPE html>
<div id="root"></div>
<script src="/main.js"></script>
```

Check the types, then bundle and serve it with [esbuild](https://esbuild.github.io):

```bash
npx tsc
npx esbuild src/main.tsx --bundle --outfile=public/main.js --servedir=public
```

Open http://localhost:8000 and click the button.

Exactly one module renders the app. It appears after every module has been configured, so the modules can be loaded in any order. An app made with another framework needs the packages for that framework instead.

## Follow a value as it changes

`useObservableValue` renders a component again each time a value changes, so several components can show what one service holds. It takes any object with a `value` and an `onChanged` function, which adds a callback and returns an object with a `remove` function. This service is one, made with `EventEmitter` from `@sprig/event-emitter`:

```bash
npm install @sprig/event-emitter
```

```tsx
import { createService, ModuleLoader, Singleton, type IModule, type IModuleConfigurator, type IServiceRegistration } from "@shrub/core";
import { IReactConfiguration, ReactModule, useObservableValue, useService, type IObservableValue } from "@shrub/react";
import { EventEmitter } from "@sprig/event-emitter";

const IScoreService = createService<IScoreService>("score-service");
interface IScoreService extends IObservableValue<number> {
    addPoint(): void;
}

@Singleton
class ScoreService implements IScoreService {
    private readonly changed = new EventEmitter("score-changed");

    readonly onChanged = this.changed.event;
    value = 0;

    addPoint(): void {
        this.value++;
        this.changed.emit();
    }
}

function AddPoint() {
    const score = useService(IScoreService);
    return <button onClick={() => score.addPoint()}>Add a point</button>;
}

function Score() {
    return <p>The score is {useObservableValue(useService(IScoreService))}</p>;
}

class ScoreModule implements IModule {
    readonly name = "score";
    readonly dependencies = [ReactModule];

    configureServices(registration: IServiceRegistration): void {
        registration.register(IScoreService, ScoreService);
    }

    configure({ config }: IModuleConfigurator): void {
        config.get(IReactConfiguration).render(<><AddPoint /><Score /></>);
    }
}

ModuleLoader.load([ScoreModule]);
```

When the value is an object or an array, keep giving the same one until it changes, and a new one when it does. React only compares which object it is, and not what is inside.

## Settings

Settings for this module go under the name `react`:

| Setting | What it does |
| --- | --- |
| `el` | The id of the element to render into, with or without `#`. The default is `root`. |

To render the first example into an element with the id `main`, replace its last line with these:

```typescript
ModuleLoader.load({
    modules: [CounterModule],
    settings: { react: { el: "main" } }
});
```

## Related packages

- [@shrub/react-router](https://github.com/jjvainav/shrub/tree/master/packages/react-router) lets each module add its own pages.
