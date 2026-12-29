/** Thrown when Linefit does not know how Fluent Bit would behave. The message is shown to people. */
export class Refused extends Error {}

/** Thrown for one line when Linefit cannot tell what Fluent Bit would do with it. The message is shown to people. */
export class Unsure extends Error {}

export type CastType = "integer" | "float" | "bool" | "hex" | "string";

export type Format = "regex" | "json" | "logfmt" | "ltsv";

/** A Decode_Field or Decode_Field_As line. Only the json decoder is handled. */
export interface Decoder {
  /** True for Decode_Field_As, which puts the decoded object in place of the text. False for Decode_Field, which adds its keys to the record. */
  replace: boolean;
  field: string;
  /** try_next or do_next, kept so that downloads say the same. With one rule it changes nothing. */
  action: string | null;
}

export interface Parser {
  name: string;
  format: Format;
  regex: string | null;
  timeKey: string;
  timeFormat: string | null;
  timeKeep: boolean;
  /** Seconds east of UTC, used when the time format has no zone. */
  timeOffset: number;
  skipEmpty: boolean;
  types: Record<string, CastType>;
  /** Logfmt_No_Bare_Keys: a key with no = makes the whole line fail. */
  noBareKeys: boolean;
  decoder: Decoder | null;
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
      /** Why the line does not fit, when the format knows. Shown to people. */
      why?: string;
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
