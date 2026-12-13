import ael
import ael.impl
import ael.ref

engine = ael.Component("engine") {
    title = "Project evidence and analysis"
    statement = "Bind input to a project, index versioned passages and keep interpretation under review."
}
engine_files = impl.Bind(ref.component("engine")) {
    owns = [impl.glob("native/**"), impl.glob("knowledge_engine/**")]
    verified_by = [impl.file("native/standalone.test.mjs")]
}

snapshot = ael.State(ref.component("engine"), "edition") {
    title = "Versioned evidence"
    statement = "The project ledger stores passage text, locators and source nodes by book and version."
    form = "store"
    persistence = "disk"
    consistency = "Project transaction with an explicit current edition and preserved history."
}
intake = ael.Operation(ref.component("engine"), "read-book") {
    title = "Read a publication"
    statement = "Run the local reader on a project-authorised file and return its source tree with unreviewed reading units."
    pre = ["The source resolves inside the bound root."]
    post = ["Original passage IDs and locators survive. Visual associations remain candidates."]
    errors = { invalid = "Reject invalid ranges, missing evidence and source drift before returning a tree." }
    effects = ["io", "blocking", "allocates"]
    preserves = [ref.invariant("book-evidence")]
}
intake_code = impl.Bind(ref.component("engine").operation("read-book")) {
    code = [impl.symbol("read_book", file="knowledge_engine/reading.py"), impl.symbol("parseDocumentJSON", file="native/parsers.ts"), impl.symbol("parseDocument", file="native/parsers.ts"), impl.symbol("build", file="knowledge_engine/engines.py")]
    verified_by = [impl.file("native/foundations-consulting.test.mjs"), impl.file("native/book-tree.test.mjs")]
}
trust = ael.Invariant("book-evidence") {
    title = "Reading evidence remains reviewable"
    statement = "Each unit refers to source passages. Reading a book grants no authority to publish a claim."
    category = "consistency"
    scope = [ref.component("engine")]
}
trust_checks = impl.Bind(ref.invariant("book-evidence")) {
    verified_by = [impl.file("native/foundations-consulting.test.mjs"), impl.file("native/book-tree.test.mjs")]
}

packet = ael.Operation(ref.component("engine"), "read-unit") {
    title = "Recover edition-bound reading units"
    statement = "Expose reading unit membership alongside the original passage locator in bounded evidence packets."
    reads = [ref.component("engine").state("edition")]
    pre = ["Select a book and unit in the bound ledger."]
    post = ["Historical records without reading units remain readable."]
    errors = { unknown = "Reject a missing book version or unit." }
    effects = ["io", "allocates"]
    preserves = [ref.invariant("book-evidence")]
}
packet_code = impl.Bind(ref.component("engine").operation("read-unit")) {
    code = [impl.symbol("SourceNavigation::unit", file="native/source-navigation.ts"), impl.symbol("conceptPacket", file="native/foundational-concepts.ts")]
    verified_by = [impl.file("native/book-tree.test.mjs")]
}
