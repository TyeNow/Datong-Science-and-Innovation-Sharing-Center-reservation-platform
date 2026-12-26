/** @type {import('jest').Config} */
module.exports = {
  moduleFileExtensions: ["js", "json", "ts"],
  rootDir: ".",
  testRegex: "test/.*\\.spec\\.ts$",
  transform: { "^.+\\.ts$": "ts-jest" },
  collectCoverageFrom: ["src/**/*.ts", "!src/generated/**", "!src/main.ts"],
  testEnvironment: "node",
  moduleNameMapper: {
    "^@/(.*)$": "<rootDir>/src/$1",
  },
};
