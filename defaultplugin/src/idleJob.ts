import { useEffect, useState } from "react";

export type Job<T> = Generator<void, T, void>;

type Running = { job: Job<unknown>, done: (v: unknown) => void, dead: boolean };

const SLICE_MS = 6;
const jobs: Running[] = [];
let scheduled = false;
const channel = typeof MessageChannel === "function" ? new MessageChannel() : null;

function schedule() {
    if (scheduled) return;
    scheduled = true;
    if (channel) channel.port2.postMessage(0);
    else setTimeout(pump, 0);
}

if (channel) channel.port1.onmessage = () => pump();

function pump() {
    scheduled = false;
    const until = performance.now() + SLICE_MS;
    while (jobs.length && performance.now() < until) {
        const r = jobs[0];
        if (r.dead) { jobs.shift(); continue; }
        let step: IteratorResult<void, unknown>;
        try {
            step = r.job.next();
        } catch {
            jobs.shift();
            continue;
        }
        if (step.done) {
            jobs.shift();
            r.done(step.value);
        } else if (jobs.length > 1) {
            jobs.push(jobs.shift()!);
        }
    }
    if (jobs.length) schedule();
}

export function startJob<T>(job: Job<T>, done: (v: T) => void) {
    const r: Running = { job, done: done as (v: unknown) => void, dead: false };
    jobs.push(r);
    schedule();
    return () => { r.dead = true; };
}

export function useJob<T>(make: () => Job<T>, deps: unknown[], initial: T): T {
    const [value, setValue] = useState<T>(initial);
    useEffect(() => startJob(make(), setValue), deps);
    return value;
}
