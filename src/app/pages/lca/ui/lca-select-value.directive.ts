import { AfterViewChecked, Directive, ElementRef, inject, input } from '@angular/core';

/**
 * Applies `[value]` on a `<select>` after its options exist. Angular otherwise sets the value before
 * options rendered by `@for` are created, so the dropdown shows its first option instead.
 */
@Directive({ selector: 'select[value]', standalone: true })
export class LcaSelectValue implements AfterViewChecked {
  readonly value = input<unknown>();
  private readonly element = inject<ElementRef<HTMLSelectElement>>(ElementRef).nativeElement;

  ngAfterViewChecked(): void {
    const next = String(this.value() ?? '');
    if (this.element.value !== next) this.element.value = next;
  }
}
