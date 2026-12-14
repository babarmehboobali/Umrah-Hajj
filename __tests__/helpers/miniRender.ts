/**
 * QA18: a tiny React renderer for Jest (node environment, no react-test-renderer in this repo). It uses the
 * react-reconciler package already present in node_modules. Host components are plain strings (tests mock
 * react-native primitives as strings), so a rendered tree is a list of {type, props, children} nodes.
 */
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-require-imports */
import React from 'react';
const Reconciler = require('react-reconciler');
const { DefaultEventPriority } = require('react-reconciler/constants');

export type HostNode = { type: string; props: Record<string, any>; children: (HostNode | { text: string })[] };

function splice(list: any[], child: any, before?: any) {
  const at = list.indexOf(child);
  if (at >= 0) list.splice(at, 1);
  if (before === undefined) list.push(child);
  else list.splice(list.indexOf(before), 0, child);
}

let priority = DefaultEventPriority;
const host = {
  supportsMutation: true, isPrimaryRenderer: false, noTimeout: -1,
  createInstance: (type: string, props: any) => ({ type, props, children: [] }),
  createTextInstance: (text: string) => ({ text }),
  appendInitialChild: (p: any, c: any) => splice(p.children, c), appendChild: (p: any, c: any) => splice(p.children, c),
  appendChildToContainer: (p: any, c: any) => splice(p.children, c),
  insertBefore: (p: any, c: any, b: any) => splice(p.children, c, b), insertInContainerBefore: (p: any, c: any, b: any) => splice(p.children, c, b),
  removeChild: (p: any, c: any) => p.children.splice(p.children.indexOf(c), 1),
  removeChildFromContainer: (p: any, c: any) => p.children.splice(p.children.indexOf(c), 1),
  finalizeInitialChildren: () => false, prepareUpdate: () => true,
  commitUpdate: (i: any, _type: string, _old: any, next: any) => { i.props = next; },
  commitTextUpdate: (i: any, _old: string, next: string) => { i.text = next; },
  shouldSetTextContent: () => false, getRootHostContext: () => ({}), getChildHostContext: (c: any) => c,
  getPublicInstance: (i: any) => i, prepareForCommit: () => null, resetAfterCommit: () => {},
  clearContainer: (c: any) => { c.children = []; }, preparePortalMount: () => {},
  scheduleTimeout: setTimeout, cancelTimeout: clearTimeout,
  setCurrentUpdatePriority: (p: number) => { priority = p; }, getCurrentUpdatePriority: () => priority,
  resolveUpdatePriority: () => priority || DefaultEventPriority,
  maySuspendCommit: () => false, startSuspendingCommit: () => {}, waitForCommitToBeReady: () => null,
  shouldAttemptEagerTransition: () => false, detachDeletedInstance: () => {}, resetFormInstance: () => {},
  requestPostPaintCallback: () => {}, trackSchedulerEvent: () => {}, resolveEventType: () => null, resolveEventTimeStamp: () => 0,
  NotPendingTransition: null, HostTransitionContext: React.createContext(null),
  hideInstance() {}, unhideInstance() {}, hideTextInstance() {}, unhideTextInstance() {}, commitMount() {}, resetTextContent() {},
};
const R = Reconciler(host);
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
const act = (fn: () => void) => { (React as any).act(fn); };

export function render(element: React.ReactElement) {
  const container: { children: HostNode[] } = { children: [] };
  const fail = (e: unknown) => { throw e; };
  const root = R.createContainer(container, 0, null, false, null, '', fail, fail, fail, null);
  const update = (el: React.ReactElement | null) => act(() => { R.updateContainerSync(el, root, null, null); R.flushSyncWork(); });
  update(element);
  const all = () => {
    const out: HostNode[] = [];
    const walk = (n: any) => { if (n.type) { out.push(n); n.children.forEach(walk); } };
    container.children.forEach(walk);
    return out;
  };
  return {
    container,
    rerender: update,
    unmount: () => update(null),
    all,
    byTestId: (id: string) => all().find((n) => n.props.testID === id),
    byLabel: (label: string) => all().find((n) => n.props.accessibilityLabel === label && n.props.onPress),
    /** Runs a state-changing callback and flushes React work synchronously. */
    act,
  };
}
export function textOf(n: HostNode | { text: string }): string {
  return 'text' in n ? n.text : n.children.map(textOf).join('');
}
