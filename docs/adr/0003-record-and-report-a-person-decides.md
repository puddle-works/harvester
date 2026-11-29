# 0003. Harvester records and reports; a person decides every move

## Status

Accepted. Stated in the first extension commit (`14d3f17`) and kept in every
release since.

## Context

The first commit says "Nothing is deprecated, transferred or sent
automatically", and the README says Harvester never deprecates, transfers,
publishes, contacts anyone or requires teams to use an offering. The README
also says the evidence records are not electronic signatures: Harvester checks
that they exist, and a person must check their content and both parties'
consent. For reaching an owner it says to open an issue or post in the Lab,
and not to collect profile emails.

Why these limits were set, and whether they are permanent: **rationale not
recorded.**

## Decision

Harvester only stores evidence, checks that the evidence a step needs is
present, and writes reports. It takes no action on extensions, owners or
consumers, and never starts tracking anything by itself.

## Consequences

- Every stage change, decision and adoption is a deliberate command by a
  person.
- Extensions found in the registry appear as "Not yet tracked"; none are
  tracked automatically.
- Outreach, discovery and conversations with owners happen outside
  Harvester; `discoveryNotes` only records them.

## Questions for Mark

- Is "a person decides every move, Harvester never acts or contacts anyone" a
  permanent rule, and what is it protecting against?
