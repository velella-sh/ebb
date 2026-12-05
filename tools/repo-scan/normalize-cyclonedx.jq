def stable_ref($refs): $refs[.] // .;

# Syft can regenerate the document serial, timestamp and package IDs for the same inventory.
del(.serialNumber, .metadata.timestamp) |
(.metadata.component["bom-ref"] // null) as $root_ref |
(.components // [] | sort_by(.purl, .name, .version, del(.["bom-ref"]))) as $components |
($components | to_entries |
  map(select(.value["bom-ref"] | type == "string") |
    {key: .value["bom-ref"], value: "component-\(.key + 1)"}) |
  from_entries |
  if $root_ref == null then . else .[$root_ref] = $root end) as $refs |

if $root_ref == null then . else .metadata.component["bom-ref"] = $root end |
.components = ($components | map(if has("bom-ref") then .["bom-ref"] |= stable_ref($refs) else . end)) |
if has("dependencies") then
  .dependencies |= (map(
    .ref |= stable_ref($refs) |
    if has("dependsOn") then .dependsOn |= (map(stable_ref($refs)) | sort) else . end |
    if has("provides") then .provides |= (map(stable_ref($refs)) | sort) else . end
  ) | sort_by(.ref))
else . end
