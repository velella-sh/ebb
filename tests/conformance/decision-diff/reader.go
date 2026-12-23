package main

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
)

type evaluation struct {
	Outcome  string `json:"outcome"`
	Deadline string `json:"deadline"`
}
type document struct {
	SchemaVersion string `json:"schemaVersion"`
	Query         struct {
		Purl string `json:"purl"`
	} `json:"query"`
	Effect      string                `json:"effect"`
	Interaction bool                  `json:"interaction"`
	Reasons     []string              `json:"reasons"`
	Evaluations map[string]evaluation `json:"evaluations"`
}
type expected struct {
	SchemaVersion string   `json:"schemaVersion"`
	Purl          string   `json:"purl"`
	Effect        string   `json:"effect"`
	Interaction   bool     `json:"interaction"`
	Reasons       []string `json:"reasons"`
	Evaluations   []string `json:"evaluations"`
}

func fail(message string) {
	fmt.Fprintln(os.Stderr, message)
	os.Exit(1)
}

func read(file string, target any) {
	data, err := os.ReadFile(file)
	if err != nil {
		panic(err)
	}
	if err := json.Unmarshal(data, target); err != nil {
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
	if doc.SchemaVersion != exp.SchemaVersion || doc.Effect != exp.Effect || doc.Interaction != exp.Interaction {
		fail("header mismatch")
	}
	if doc.Query.Purl != exp.Purl || !reflect.DeepEqual(doc.Reasons, exp.Reasons) {
		fail("query mismatch")
	}
	rows := []string{}
	for _, name := range []string{"fromDateFromData", "toDateFromData", "fromDateToData", "toDateToData"} {
		rows = append(rows, name+" "+doc.Evaluations[name].Outcome+" "+doc.Evaluations[name].Deadline)
	}
	if !reflect.DeepEqual(rows, exp.Evaluations) {
		fail("evaluations mismatch")
	}
	fmt.Println("ok decision-diff go")
}
