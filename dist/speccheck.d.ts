/**
 * Compile a written replay spec with the project's TypeScript (or watchingeye's own) and return what stops it
 * from running. Missing modules and types are not counted: only the file itself. [] when TypeScript is absent.
 */
export declare function checkSpec(file: string): Promise<string[]>;
