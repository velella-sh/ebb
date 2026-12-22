package main

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
)

type change struct {
	Purl string `json:"purl"`
	From string `json:"from"`
	To   string `json:"to"`
}
type step struct {
	Changes []change `json:"changes"`
}
type path struct {
	StepCount int    `json:"stepCount"`
	Steps     []step `json:"steps"`
}
type blocker struct {
	Reason string `json:"reason"`
}
type document struct {
	SchemaVersion string `json:"schemaVersion"`
	Query         struct {
		AsOf string `json:"asOf"`
	} `json:"query"`
	Status        string    `json:"status"`
	Complete      bool      `json:"complete"`
	Paths         []path    `json:"paths"`
	Blockers      []blocker `json:"blockers"`
	VisitedStates int       `json:"visitedStates"`
}
type expected struct {
	SchemaVersion  string   `json:"schemaVersion"`
	AsOf           string   `json:"asOf"`
	Status         string   `json:"status"`
	Complete       bool     `json:"complete"`
	StepCount      int      `json:"stepCount"`
	Changes        []string `json:"changes"`
	BlockerReasons []string `json:"blockerReasons"`
	VisitedStates  int      `json:"visitedStates"`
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
	if doc.SchemaVersion != exp.SchemaVersion || doc.Status != exp.Status || doc.Complete != exp.Complete {
		fail("header mismatch")
	}
	if doc.Query.AsOf != exp.AsOf || doc.VisitedStates != exp.VisitedStates {
		fail("query mismatch")
	}
	if len(doc.Paths) == 0 || doc.Paths[0].StepCount != exp.StepCount {
		fail("step count mismatch")
	}
	changes := []string{}
	for _, item := range doc.Paths[0].Steps {
		for _, c := range item.Changes {
			changes = append(changes, c.Purl+"@"+c.From+">"+c.To)
		}
	}
	if !reflect.DeepEqual(changes, exp.Changes) {
		fail("changes mismatch")
	}
	reasons := []string{}
	for _, item := range doc.Blockers {
		reasons = append(reasons, item.Reason)
	}
	if !reflect.DeepEqual(reasons, exp.BlockerReasons) {
		fail("blockers mismatch")
	}
	fmt.Println("ok upgrade-paths go")
}
