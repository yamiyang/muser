import Element from '../element';
import { signUpdateChain, canDirectUpdate, collectDirectRender } from './render';
import { StaleStatus } from '../const/render';

export default class Updater {
  readonly coverElements = new Set<Element>();
  private ticket: number | null = null;
  needDirectRender = false;

  constructor(private element: Element) {}

  addCoverElement(element: Element) {
    this.coverElements.add(element);
  }

  private schedule() {
    if (this.ticket !== null) return;
    this.ticket = requestAnimationFrame(() => {
      this.ticket = null;
      collectDirectRender(this.element);
    });
  }

  update() {
    let updateRoot = this.element;
    while (!canDirectUpdate(updateRoot) && updateRoot.$.father) {
      updateRoot = updateRoot.$.father;
    }
    updateRoot.$.updater.needDirectRender = true;
    signUpdateChain(this.element, StaleStatus.Updater, updateRoot);
    (this.element.$.root?.$.updater || this).schedule();
  }
}
