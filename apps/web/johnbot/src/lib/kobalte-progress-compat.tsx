import React, { createContext, useContext } from "react";
import { useCompatibleRef } from "./react-ref-compat";

const Context = createContext({ indeterminate: false, current: 0 });

export function Root({ as: Tag = "div", ref, value = 0, minValue = 0, maxValue = 100, indeterminate = false, getValueLabel, style, children, ...props }: any) {
  const min = Number(minValue), max = Number(maxValue);
  const current = Math.min(max, Math.max(min, Number(value) || 0));
  const percent = max > min ? (current - min) / (max - min) * 100 : 0;
  const domRef = useCompatibleRef(ref);
  return <Context.Provider value={{ indeterminate, current }}><Tag {...props} ref={domRef} role="progressbar" aria-valuemin={min} aria-valuemax={max} aria-valuenow={indeterminate ? undefined : current} aria-valuetext={!indeterminate && getValueLabel ? getValueLabel({ value: current, min, max }) : undefined} data-indeterminate={indeterminate ? "" : undefined} style={{...style, "--kb-progress-fill-width": `${percent}%`}}>{children}</Tag></Context.Provider>;
}

export function Track({ as: Tag = "div", ref, ...props }: any) { return <Tag {...props} ref={useCompatibleRef(ref)} />; }
export function Fill({ as: Tag = "div", ref, ...props }: any) { const state = useContext(Context); return <Tag {...props} ref={useCompatibleRef(ref)} data-indeterminate={state.indeterminate ? "" : undefined} />; }
export function Label({ as: Tag = "span", ...props }: any) { return <Tag {...props}/>; }
export function ValueLabel({ as: Tag = "span", children, ...props }: any) { const state = useContext(Context); return <Tag {...props}>{children ?? state.current}</Tag>; }
