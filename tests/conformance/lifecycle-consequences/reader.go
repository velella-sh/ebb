package main

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
)

type query struct {
	Purl    string `json:"purl"`
	Version string `json:"version"`
	AsOf    string `json:"asOf"`
}

type document struct {
	SchemaVersion string           `json:"schemaVersion"`
	Query         query            `json:"query"`
	Milestones    []map[string]any `json:"milestones"`
	Operations    []map[string]any `json:"operations"`
}

type expected struct {
	SchemaVersion  string   `json:"schemaVersion"`
	Query          query    `json:"query"`
	MilestoneFields []string `json:"milestoneFields"`
	SourceFields   []string `json:"sourceFields"`
	OperationFields []string `json:"operationFields"`
	MilestoneCount int      `json:"milestoneCount"`
	OperationCount int      `json:"operationCount"`
	Events         []string `json:"events"`
	Statuses       []string `json:"statuses"`
}

func read(path string, value any) {
	raw, err := os.ReadFile(path)
	if err != nil {
		panic(err)
	}
	if err := json.Unmarshal(raw, value); err != nil {
		panic(err)
	}
}

func main() {
	dir := "."
	if len(os.Args) > 1 {
		dir = os.Args[1]
	}
	var doc document
	var exp expected
	read(filepath.Join(dir, "positive.json"), &doc)
	read(filepath.Join(dir, "expected.json"), &exp)
	if doc.SchemaVersion != exp.SchemaVersion || !reflect.DeepEqual(doc.Query, exp.Query) ||
		len(doc.Milestones) != exp.MilestoneCount || len(doc.Operations) != exp.OperationCount {
		fmt.Fprintln(os.Stderr, "lifecycle-consequences Go reader mismatch")
		os.Exit(1)
	}
	for i, milestone := range doc.Milestones {
		for _, field := range exp.MilestoneFields {
			if _, ok := milestone[field]; !ok {
				fmt.Fprintln(os.Stderr, "missing milestone field", field)
				os.Exit(1)
			}
		}
		if milestone["event"] != exp.Events[i] || milestone["event"] == "shutdown" {
			fmt.Fprintln(os.Stderr, "milestone event mismatch")
			os.Exit(1)
		}
		source, ok := milestone["source"].(map[string]any)
		if !ok {
			fmt.Fprintln(os.Stderr, "missing milestone source")
			os.Exit(1)
		}
		for _, field := range exp.SourceFields {
			if _, ok := source[field]; !ok {
				fmt.Fprintln(os.Stderr, "missing source field", field)
				os.Exit(1)
			}
		}
	}
	for i, operation := range doc.Operations {
		for _, field := range exp.OperationFields {
			if _, ok := operation[field]; !ok {
				fmt.Fprintln(os.Stderr, "missing operation field", field)
				os.Exit(1)
			}
		}
		if operation["status"] != exp.Statuses[i] {
			fmt.Fprintln(os.Stderr, "operation status mismatch")
			os.Exit(1)
		}
		evidence, ok := operation["evidence"].([]any)
		if !ok || len(evidence) == 0 {
			fmt.Fprintln(os.Stderr, "missing operation evidence")
			os.Exit(1)
		}
	}
	fmt.Println("ok lifecycle-consequences go")
}
