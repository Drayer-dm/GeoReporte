import type { AfterViewInit, OnDestroy } from '@angular/core';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  model,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { GestureController } from '@ionic/angular';
import type { Gesture } from '@ionic/angular';

import { computeSnaps, nearestSnap, nextSnap, type SheetSnap } from './sheet-snap';

export type { SheetSnap } from './sheet-snap';

@Component({
  selector: 'gr-bottom-sheet',
  templateUrl: 'bottom-sheet.component.html',
  styleUrl: 'bottom-sheet.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BottomSheetComponent implements AfterViewInit, OnDestroy {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly gestureCtrl = inject(GestureController);

  readonly snap = model<SheetSnap>('peek');
  readonly peekHeight = input(112);
  readonly heightChange = output<number>();

  private readonly header = viewChild.required<ElementRef<HTMLElement>>('header');

  private readonly containerH = signal(0);
  protected readonly dragging = signal(false);
  protected readonly visible = signal(112);

  protected readonly snaps = computed(() => computeSnaps(this.containerH(), this.peekHeight()));
  protected readonly fullH = computed(() => this.snaps().full);
  protected readonly offset = computed(() => this.fullH() - this.visible());

  private gesture?: Gesture;
  private resizeObserver?: ResizeObserver;
  private startH = 0;

  constructor() {
    effect(() => {
      const target = this.snaps()[this.snap()];
      untracked(() => {
        if (!this.dragging()) {
          this.animateTo(target);
        }
      });
    });
  }

  ngAfterViewInit(): void {
    const parent = this.host.nativeElement.parentElement;
    if (parent) {
      this.containerH.set(parent.clientHeight);
      this.resizeObserver = new ResizeObserver(() => this.containerH.set(parent.clientHeight));
      this.resizeObserver.observe(parent);
    }

    this.gesture = this.gestureCtrl.create({
      el: this.header().nativeElement,
      gestureName: 'gr-bottom-sheet',
      direction: 'y',
      threshold: 4,
      onStart: () => {
        this.startH = this.visible();
        this.dragging.set(true);
      },
      onMove: (detail) => {
        const { peek, full } = this.snaps();
        this.visible.set(Math.min(Math.max(this.startH - detail.deltaY, peek), full));
        this.heightChange.emit(this.visible());
      },
      onEnd: (detail) => {
        this.dragging.set(false);
        const target = nearestSnap(this.visible(), detail.velocityY, this.snaps());
        this.snap.set(target);
        this.animateTo(this.snaps()[target]);
      },
    });
    this.gesture.enable(true);
  }

  ngOnDestroy(): void {
    this.gesture?.destroy();
    this.resizeObserver?.disconnect();
  }

  protected cycle(): void {
    this.snap.set(nextSnap(this.snap()));
  }

  protected onTransitionEnd(event: TransitionEvent): void {
    if (event.target === event.currentTarget && event.propertyName === 'transform' && !this.dragging()) {
      this.heightChange.emit(this.visible());
    }
  }

  /** Anima a una altura y la avisa YA, para que el padre (FAB, controles)
   *  anime en paralelo con el panel en vez de esperar a que termine. */
  private animateTo(height: number): void {
    this.visible.set(height);
    this.heightChange.emit(height);
  }
}
