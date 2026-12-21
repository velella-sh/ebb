package main

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
)

type query struct {
	Subject        string  `json:"subject"`
	Version        string  `json:"version"`
	Runtime        string  `json:"runtime"`
	RuntimeVersion string  `json:"runtimeVersion"`
	Evidence       string  `json:"evidence"`
	Scope          string  `json:"scope"`
	AsOf           *string `json:"asOf"`
	ObservedAt     *string `json:"observedAt"`
}

type document struct {
	SchemaVersion string           `json:"schemaVersion"`
	Status        string           `json:"status"`
	Reason        string           `json:"reason"`
	SourceIds     []string         `json:"sourceIds"`
	Supporting    []string         `json:"supporting"`
	Opposing      []string         `json:"opposing"`
	Query         query            `json:"query"`
	Accepted      []map[string]any `json:"accepted"`
	Rejected      []map[string]any `json:"rejected"`
	Unresolved    []map[string]any `json:"unresolved"`
}

type expected struct {
	SchemaVersion  string   `json:"schemaVersion"`
	Status         string   `json:"status"`
	Reason         string   `json:"reason"`
	SourceIds      []string `json:"sourceIds"`
	Supporting     []string `json:"supporting"`
	Opposing       []string `json:"opposing"`
	Query          query    `json:"query"`
	DecisionFields []string `json:"decisionFields"`
	AcceptedCount  int      `json:"acceptedCount"`
	RejectedCount  int      `json:"rejectedCount"`
	Unresolved     int      `json:"unresolvedCount"`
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
	if doc.SchemaVersion != exp.SchemaVersion || doc.Status != exp.Status || doc.Reason != exp.Reason ||
		!reflect.DeepEqual(doc.SourceIds, exp.SourceIds) || !reflect.DeepEqual(doc.Supporting, exp.Supporting) ||
		!reflect.DeepEqual(doc.Opposing, exp.Opposing) || !reflect.DeepEqual(doc.Query, exp.Query) ||
		len(doc.Accepted) != exp.AcceptedCount || len(doc.Rejected) != exp.RejectedCount ||
		len(doc.Unresolved) != exp.Unresolved {
		fmt.Fprintln(os.Stderr, "evidence-resolution Go reader mismatch")
		os.Exit(1)
	}
	for _, group := range [][]map[string]any{doc.Accepted, doc.Rejected, doc.Unresolved} {
		for _, decision := range group {
			for _, field := range exp.DecisionFields {
				if _, ok := decision[field]; !ok {
					fmt.Fprintln(os.Stderr, "missing decision field", field)
					os.Exit(1)
				}
			}
		}
	}
	fmt.Println("ok evidence-resolution go")
}
