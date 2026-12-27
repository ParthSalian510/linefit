/** Thrown when Linefit does not know how Fluent Bit would behave. The message is shown to people. */
export class Refused extends Error {}

export type CastType = "integer" | "float" | "bool" | "hex" | "string";

export interface Parser {
  name: string;
  format: "regex" | "json";
  regex: string | null;
  timeKey: string;
  timeFormat: string | null;
  timeKeep: boolean;
  /** Seconds east of UTC, used when the time format has no zone. */
  timeOffset: number;
  skipEmpty: boolean;
  types: Record<string, CastType>;
}

export type Value = string | number | bigint | boolean | null | Value[] | { [key: string]: Value };

/** A moment in Fluent Bit's own form: whole seconds since 1970, plus nanoseconds. */
export interface Moment {
  seconds: number;
  nanos: number;
}

export type Fit =
  | {
      fits: false;
      /** Set when Linefit cannot tell what Fluent Bit would do with this line, with the reason. */
      unsure: string | null;
    }
  | {
      fits: true;
      fields: Record<string, Value>;
      /** Null means Fluent Bit stamps the record with the time it arrived. */
      time: Moment | null;
      /** Set when a time was found in the line but did not match Time_Format. */
      badTime: string | null;
      /** True when Fluent Bit reads the line, then silently throws the record away because of its date. */
      lost: boolean;
    };
