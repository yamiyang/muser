export enum ENV {
  browser,
  node,
  worker,
}

const env =
  typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope
    ? ENV.worker
    : typeof window !== 'undefined'
    ? ENV.browser
    : ENV.node;

export default env;
