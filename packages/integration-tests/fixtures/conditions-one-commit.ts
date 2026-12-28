import { afterNextRender, Component, ElementRef, inject, input, signal } from '@angular/core';
import { View } from '@ng-native/components';
import { type Engine, type EngineNode, HostEngine } from '@ng-native/fabric';
import { ColorScheme, Screen } from '@ng-native/device';

const SHEET = `
  .scheme { background-color: light-dark(#ffffff, #000000); }
  .size { background-color: #ffffff; }
  @media (min-width: 600px) { .size { background-color: #000000; } }
`;

/** One colour from the sheet beside the same one bound from `ColorScheme.current()`. */
@Component({
  selector: 'app-bound-scheme',
  imports: [View],
  template: `
    <view class="scheme"></view>
    <view [style]="{ backgroundColor: scheme.current() === 'dark' ? '#000000' : '#ffffff' }"></view>
  `,
  styles: SHEET,
})
export class BoundScheme {
  protected readonly scheme = inject(ColorScheme);
}

/** `BoundScheme`, made once `shown` is set: its `ColorScheme` subscribes after `watchConditions`. */
@Component({
  selector: 'app-late-scheme',
  imports: [BoundScheme],
  template: `
    @if (shown()) {
      <app-bound-scheme />
    }
  `,
})
export class LateScheme {
  readonly shown = input(false);
}

/** One colour from a media query beside the same one bound from `Screen`. */
@Component({
  selector: 'app-bound-size',
  imports: [View],
  template: `
    <view class="size"></view>
    <view
      [style]="{ backgroundColor: screen.window().width >= 600 ? '#000000' : '#ffffff' }"
    ></view>
  `,
  styles: SHEET,
})
export class BoundSize {
  protected readonly screen = inject(Screen);
}

/** A colour from the sheet and nothing bound, so a theme change dirties no view. */
@Component({
  selector: 'app-sheet-only',
  imports: [View],
  template: `<view class="scheme"></view>`,
  styles: SHEET,
})
export class SheetOnly {}

/** `SheetOnly` with a binding that throws in the dark. */
@Component({
  selector: 'app-throws-in-dark',
  imports: [View],
  template: `<view class="scheme" [testID]="name()"></view>`,
  styles: SHEET,
})
export class ThrowsInDark {
  private readonly scheme = inject(ColorScheme);

  protected name(): string {
    if (this.scheme.current() === 'dark') throw new Error('no name in the dark');
    return 'named';
  }
}

/** `ThrowsInDark` twice: the pass stops at the first, with the second still to be checked. */
@Component({
  selector: 'app-throws-in-dark-twice',
  imports: [ThrowsInDark],
  template: `
    <app-throws-in-dark />
    <app-throws-in-dark />
  `,
})
export class ThrowsInDarkTwice {}

/** `ThrowsInDark` beside a colour bound to a signal the test sets from `engine.watchViewport`. */
@Component({
  selector: 'app-throws-beside-watcher',
  imports: [ThrowsInDark, View],
  template: `
    <view [style]="{ backgroundColor: dark() ? '#000000' : '#ffffff' }"></view>
    <app-throws-in-dark />
  `,
})
export class ThrowsBesideWatcher {
  readonly dark = signal(false);
}

/** A colour bound to a signal the test sets from `engine.watchViewport`. */
@Component({
  selector: 'app-bound-watcher',
  imports: [View],
  template: `
    <view class="scheme"></view>
    <view [style]="{ backgroundColor: dark() ? '#000000' : '#ffffff' }"></view>
  `,
  styles: SHEET,
})
export class BoundWatcher {
  readonly dark = signal(false);
}

/** A view a wide window brings in, which fades in by `animate.enter`. */
@Component({
  selector: 'app-enters-when-wide',
  imports: [View],
  template: `
    @if (screen.window().width >= 600) {
      <view testID="panel" class="panel" animate.enter="enter"></view>
    }
  `,
  styles: `
    .panel {
      opacity: 1;
      transition: opacity 20s linear;
    }
    .enter {
      opacity: 0;
    }
  `,
})
export class EntersWhenWide {
  protected readonly screen = inject(Screen);
}

/** A view that settles its own opacity once it has rendered, before a frame has drawn it. */
@Component({
  selector: 'app-settles-late',
  imports: [View],
  template: `<view testID="panel" class="panel" [class.enter]="settled()"></view>`,
  styles: `
    .panel {
      opacity: 1;
      transition: opacity 200ms linear;
    }
    .enter {
      opacity: 0;
    }
  `,
})
export class SettlesLate {
  protected readonly settled = signal(false);

  constructor() {
    afterNextRender(() => queueMicrotask(() => this.settled.set(true)));
  }
}

@Component({
  selector: 'app-settles-when-wide',
  imports: [SettlesLate],
  template: `
    @if (screen.window().width >= 600 || shown()) {
      <app-settles-late />
    }
  `,
})
export class SettlesWhenWide {
  readonly shown = input(false);
  protected readonly screen = inject(Screen);
}

/** A view that reads its native tag once it has rendered, as `[nativeGesture]` does to attach. */
@Component({
  selector: 'app-reads-tag',
  imports: [View],
  template: `<view class="scheme"></view>`,
  styles: SHEET,
})
export class ReadsTag {
  static readonly tags: (number | null)[] = [];

  constructor() {
    const engine = inject(HostEngine) as Engine;
    const host = inject<ElementRef<EngineNode>>(ElementRef).nativeElement;
    afterNextRender(() => ReadsTag.tags.push(engine.tagOf(host.childList[0]!)));
  }
}

@Component({
  selector: 'app-reads-tag-in-dark',
  imports: [ReadsTag],
  template: `
    @if (scheme.current() === 'dark') {
      <app-reads-tag />
    }
  `,
})
export class ReadsTagInDark {
  protected readonly scheme = inject(ColorScheme);
}
