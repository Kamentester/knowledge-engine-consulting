# Release checks

The project source uses the [MIT License](LICENSE.txt). The repository owner approves the first public release. Preserve [third-party notices](NOTICE.txt) when distributing the source.

## Verify a clean checkout

1. Use Node.js 26, Python 3.12, and a C/C++ toolchain. Install the [parser requirements](requirements-extraction.txt) in a Python virtual environment outside the checkout. Set `KE_PARSER_PYTHON` to that environment's absolute Python path.
2. In `native/`, run `npm ci`, `npm run typecheck`, and `npm test`. The core suite tests TXT, EPUB, and PDF intake, the foreground watcher, source separation, and confirmed user preferences. To include the Word test, install Docling 2.126.0 with the parser requirements and set `KE_TEST_OFFICE=1`. A skip does not verify Office conversion.
3. Check the staged file list and the complete release tree. Include only public source, documentation, synthetic fixtures, and build files. Exclude local architecture metadata, engine homes, review bundles, original documents, databases, installed dependencies, and credentials.
4. Check that the Book Tree tests ran. Verify that a newly processed book retains its passage IDs and locators, that earlier editions remain readable, and that selected PDF images match the source pages. Follow the [visual review example](FOUNDATIONS.md#inspect-a-diagram-or-spread) with a synthetic PDF.

If Apple's compiler cannot find the standard C++ header `memory`, first check that the Command Line Tools and SDK match. On an SDK that supplies the headers, set `CPLUS_INCLUDE_PATH="$(xcrun --sdk macosx --show-sdk-path)/usr/include/c++/v1"` for the build. This changes the shell environment only.

See the [quick start](README.md) for normal operation. GitHub Actions is configured to run the core suite on Linux and macOS.
