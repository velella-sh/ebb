// Command reader-parity answers {purl, version} lines with the Go reader's verdict.
package main

import (
	"bufio"
	"encoding/json"
	"log"
	"os"
	"path/filepath"

	ebb "github.com/velella-sh/ebb-go"
)

func main() {
	paths, err := filepath.Glob(filepath.Join(os.Args[1], "*.json"))
	if err != nil {
		log.Fatal(err)
	}
	var registries []*ebb.Registry
	for _, path := range paths {
		file, err := os.Open(path)
		if err != nil {
			log.Fatal(err)
		}
		// Other JSON files beside the registries are not registry documents.
		if registry, err := ebb.LoadRegistry(file); err == nil && registry.SchemaVersion == "ebb.registry.v2" {
			registries = append(registries, registry)
		}
		file.Close()
	}
	data, err := os.ReadFile(os.Args[2])
	if err != nil {
		log.Fatal(err)
	}
	var aliases map[string]string
	if err := json.Unmarshal(data, &aliases); err != nil {
		log.Fatal(err)
	}
	checker, err := ebb.NewChecker(ebb.WithRegistry(registries...), ebb.WithAliases(aliases))
	if err != nil {
		log.Fatal(err)
	}
	input := bufio.NewScanner(os.Stdin)
	output := json.NewEncoder(os.Stdout)
	for input.Scan() {
		var query struct{ PURL, Version string }
		if err := json.Unmarshal(input.Bytes(), &query); err != nil {
			log.Fatal(err)
		}
		answer := ""
		if result, err := checker.Check(query.PURL, query.Version); err != nil {
			answer = "error: " + err.Error()
		} else {
			answer = string(result.Verdict)
		}
		if err := output.Encode(answer); err != nil {
			log.Fatal(err)
		}
	}
	if err := input.Err(); err != nil {
		log.Fatal(err)
	}
}
