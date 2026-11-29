/** Compares dotted versions segment by segment; missing segments count as 0. */
export declare function compareVersions(left: number[], right: number[]): number;
/** Splits `1.2.3-beta` into `[1, 2, 3]`, ignoring any pre-release suffix. */
export declare function parseVersion(value: string): number[];
/** Whether `candidate` is a newer version than `current`. */
export declare function isNewerVersion(candidate?: string, current?: string): boolean;
/** Whether a plugin written against `required` can run on `provided`. */
export declare function isApiVersionCompatible(required: string, provided: string): boolean;
/** Engine range check used by `engines.workbench` and registry entries. */
export declare function satisfiesVersion(range: string, version: string): boolean;
