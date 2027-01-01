import pkg from "../../package.json" with { type: "json" };

/** Current published package version read from the root `package.json`. */
export const PACKAGE_VERSION: string = pkg.version;
