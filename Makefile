# Registry reads go through the swamp CLI (Deno.Command), which swamp flags.
ACCEPTED_WARNINGS = deno-command
# Publishing, and its dry run, also check that the published version's review
# is still in swamp-extension-review/ (ADR 0007).
PUBLISH_TESTS ?= $(MAKE) test review-check

include puddle.mk

.PHONY: test review-check
test: ## Run every test
	$(DENO) test --allow-read --allow-write --allow-env --allow-run=git,sh extensions/models/ tools/

review-check: ## The registry's published version still has its review here
	$(DENO) run --allow-read --allow-run=swamp tools/review_check.ts
