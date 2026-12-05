// Minimal types for ua-parser-js 1.x (MIT), which ships none. Only what
// server/widget/details.ts uses. Don't add @types/ua-parser-js or move to
// 2.x (AGPL-3.0); see docs/TECH-STACK.md.
declare module "ua-parser-js" {
  namespace UAParser {
    interface IBrowser {
      name?: string;
      version?: string;
      major?: string;
    }
    interface IOS {
      name?: string;
      version?: string;
    }
  }

  class UAParser {
    constructor(ua?: string);
    getBrowser(): UAParser.IBrowser;
    getOS(): UAParser.IOS;
  }

  export = UAParser;
}
