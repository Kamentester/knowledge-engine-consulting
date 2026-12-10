# Release checks

The project source uses the [MIT License](LICENSE.txt). The repository owner approves the first public release. Preserve [third-party notices](NOTICE.txt) when distributing the source.

## Verify a clean checkout

1. Use Node.js 26, Python 3.12, and a C/C++ toolchain. Install the [parser requirements](requirements-extraction.txt) in a Python virtual environment outside the checkout. Set `KE_PARSER_PYTHON` to that environment's absolute Python path.
2. In `native/`, run `npm ci`, `npm run typecheck`, and `npm test`. The core suite tests TXT, EPUB, and PDF intake, the foreground watcher, source separation, and confirmed user preferences. To include the Word test, install Docling 2.126.0 with the parser requirements and set `KE_TEST_OFFICE=1`. A skip does not verify Office conversion.
3. Check the files selected for publication. Keep engine homes, original documents, databases, generated artifacts, dependencies, and credentials outside the source tree. Use only synthetic fixtures. The consulting edition does not need the legacy intelligence edition, an external model service, or a shared search index.

If Apple's compiler cannot find the standard C++ header `memory`, first check that the Command Line Tools and SDK match. On an SDK that supplies the headers, set `CPLUS_INCLUDE_PATH="$(xcrun --sdk macosx --show-sdk-path)/usr/include/c++/v1"` for the build. This changes the shell environment only.

See the [quick start](README.md) for normal operation. GitHub Actions is configured to run the core suite on Linux and macOS.
