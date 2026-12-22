package main

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"sort"
)

type query struct {
	Subject        string `json:"subject"`
	Version        string `json:"version"`
	Runtime        string `json:"runtime"`
	RuntimeVersion string `json:"runtimeVersion"`
}

type answer struct {
	Status string         `json:"status"`
	Reason string         `json:"reason"`
	Row    map[string]any `json:"row"`
}

type document struct {
	SchemaVersion string           `json:"schemaVersion"`
	Query         query            `json:"query"`
	Requirements  []map[string]any `json:"requirements"`
	Documented    answer           `json:"documented"`
	Declared      answer           `json:"declared"`
	Unknowns      []map[string]any `json:"unknowns"`
}

type expected struct {
	SchemaVersion     string   `json:"schemaVersion"`
	Query             query    `json:"query"`
	DocumentedStatus  string   `json:"documentedStatus"`
	DeclaredStatus    string   `json:"declaredStatus"`
	DocumentedRowKind string   `json:"documentedRowKind"`
	DeclaredRowKind   string   `json:"declaredRowKind"`
	RequirementCount  int      `json:"requirementCount"`
	RequirementKinds  []string `json:"requirementKinds"`
	RequirementFields []string `json:"requirementFields"`
	AnswerFields      []string `json:"answerFields"`
	Unknowns          int      `json:"unknowns"`
	SourceUrls        []string `json:"sourceUrls"`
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
	if doc.SchemaVersion != exp.SchemaVersion || !reflect.DeepEqual(doc.Query, exp.Query) {
		fmt.Fprintln(os.Stderr, "python-compatibility Go reader query mismatch")
		os.Exit(1)
	}
	if doc.Documented.Status != exp.DocumentedStatus || doc.Declared.Status != exp.DeclaredStatus {
		fmt.Fprintln(os.Stderr, "python-compatibility Go reader status mismatch")
		os.Exit(1)
	}
	if doc.Documented.Row["kind"] != exp.DocumentedRowKind || doc.Declared.Row["kind"] != exp.DeclaredRowKind {
		fmt.Fprintln(os.Stderr, "python-compatibility Go reader row kind mismatch")
		os.Exit(1)
	}
	if len(doc.Requirements) != exp.RequirementCount {
		fmt.Fprintln(os.Stderr, "python-compatibility Go reader requirement count mismatch")
		os.Exit(1)
	}
	kinds := make([]string, 0, len(doc.Requirements))
	urls := map[string]bool{}
	for _, row := range doc.Requirements {
		for _, field := range exp.RequirementFields {
			if _, ok := row[field]; !ok {
				fmt.Fprintln(os.Stderr, "python-compatibility Go reader missing requirement field", field)
				os.Exit(1)
			}
		}
		kind, _ := row["kind"].(string)
		kinds = append(kinds, kind)
		source, _ := row["source"].(map[string]any)
		url, _ := source["url"].(string)
		urls[url] = true
	}
	sort.Strings(kinds)
	if !reflect.DeepEqual(kinds, exp.RequirementKinds) {
		fmt.Fprintln(os.Stderr, "python-compatibility Go reader requirement kinds mismatch")
		os.Exit(1)
	}
	sourceUrls := make([]string, 0, len(urls))
	for url := range urls {
		sourceUrls = append(sourceUrls, url)
	}
	sort.Strings(sourceUrls)
	if !reflect.DeepEqual(sourceUrls, exp.SourceUrls) {
		fmt.Fprintln(os.Stderr, "python-compatibility Go reader source URLs mismatch")
		os.Exit(1)
	}
	for _, field := range exp.AnswerFields {
		if _, ok := doc.Documented.Row[field]; ok && field == "status" {
			continue
		}
	}
	if len(doc.Unknowns) != exp.Unknowns {
		fmt.Fprintln(os.Stderr, "python-compatibility Go reader unknown mismatch")
		os.Exit(1)
	}
	fmt.Println("ok python-compatibility go")
}
