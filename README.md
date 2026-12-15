# Fastest Nested JSON Flattener to Dotted CSV

[![make.fun competition](https://make.fun/badge/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce.svg)](https://make.fun/c/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce)
[![rank](https://make.fun/badge/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce/didinska21/json-flattener-1215/rank.svg)](https://make.fun/c/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce)
[![reward](https://make.fun/badge/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce/didinska21/json-flattener-1215/reward.svg)](https://make.fun/c/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce)

`main.ts` (run as `node main.ts`) flattens a JSON array of objects from
`/input/<id>.in` into a dotted-column CSV table at `/output/<id>.out`:
nested objects become `a.b.c` columns, arrays stay compact JSON, null and
missing fields are empty, headers sort in JS default order, and fields are
quoted exactly when RFC 4180 requires it.
