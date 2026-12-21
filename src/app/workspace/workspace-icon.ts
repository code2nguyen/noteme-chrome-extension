import { ChangeDetectionStrategy, Component, CUSTOM_ELEMENTS_SCHEMA, input } from '@angular/core';
import '@c2n/feather-icons/icons/folder.js';
import '@c2n/feather-icons/icons/briefcase.js';
import '@c2n/feather-icons/icons/heart.js';
import '@c2n/feather-icons/icons/compass.js';
import '@c2n/feather-icons/icons/book-open.js';
import '@c2n/feather-icons/icons/code.js';
import '@c2n/phosphor-icons/icons/lightbulb.js';
import '@c2n/phosphor-icons/icons/notepad.js';
import { WorkspaceColor, WorkspaceIcon as Icon } from './workspace';

/** A workspace's identifier stays consistent across the switcher, editor, archive and move menu. */
const PALETTE: Record<WorkspaceColor, string> = {
  teal: 'light-dark(#2f6f73, #7cc4c2)',
  blue: 'light-dark(#497da1, #9ac5e4)',
  violet: 'light-dark(#8971af, #cbb6f7)',
  pink: 'light-dark(#9e6d81, #df9cb8)',
  green: 'light-dark(#60845b, #9dca94)',
  orange: 'light-dark(#a85b25, #f6ab73)',
  gold: 'light-dark(#8f7320, #e9cf79)',
  slate: 'light-dark(#696d75, #b3bbc9)',
};

export const workspaceColor = (color: WorkspaceColor): string => PALETTE[color];

@Component({
  selector: 'ntm-workspace-icon',
  changeDetection: ChangeDetectionStrategy.OnPush,
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  host: { 'aria-hidden': 'true', '[style.color]': 'color()' },
  styles: `
    :host {
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }
  `,
  template: `
    @switch (icon()) {
      @case ('notes') {
        <c2-phosphor-notepad></c2-phosphor-notepad>
      }
      @case ('work') {
        <c2-feather-briefcase></c2-feather-briefcase>
      }
      @case ('heart') {
        <c2-feather-heart></c2-feather-heart>
      }
      @case ('compass') {
        <c2-feather-compass></c2-feather-compass>
      }
      @case ('book') {
        <c2-feather-book-open></c2-feather-book-open>
      }
      @case ('idea') {
        <c2-phosphor-lightbulb></c2-phosphor-lightbulb>
      }
      @case ('code') {
        <c2-feather-code></c2-feather-code>
      }
      @default {
        <c2-feather-folder></c2-feather-folder>
      }
    }
  `,
})
export class WorkspaceIcon {
  readonly icon = input.required<Icon>();
  readonly color = input<string | null>(null);
}
