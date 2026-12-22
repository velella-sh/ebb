package main

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
)

type runtime struct {
	Purl    string `json:"purl"`
	Version string `json:"version"`
}
type query struct {
	Subject  string    `json:"subject"`
	Version  string    `json:"version"`
	Runtimes []runtime `json:"runtimes"`
}
type source struct {
	URL string `json:"url"`
}
type constraint struct {
	Status string `json:"status"`
}
type candidate struct {
	Source      source       `json:"source"`
	Constraints []constraint `json:"constraints"`
}
type document struct {
	SchemaVersion string      `json:"schemaVersion"`
	Query         query       `json:"query"`
	Status        string      `json:"status"`
	Reason        string      `json:"reason"`
	Accepted      []string    `json:"acceptedRowIds"`
	Rejected      []string    `json:"rejectedRowIds"`
	Candidates    []candidate `json:"candidates"`
}
type expected struct {
	SchemaVersion      string   `json:"schemaVersion"`
	Status             string   `json:"status"`
	Reason             string   `json:"reason"`
	Accepted           []string `json:"acceptedRowIds"`
	Rejected           []string `json:"rejectedRowIds"`
	CandidateCount     int      `json:"candidateCount"`
	ConstraintStatuses []string `json:"constraintStatuses"`
	SourceURL          string   `json:"sourceUrl"`
}

func main() {
	dir := "."
	if len(os.Args) > 1 {
		dir = os.Args[1]
	}
	var doc document
	var exp expected
	data, err := os.ReadFile(filepath.Join(dir, "positive.json"))
	if err != nil {
		panic(err)
	}
	if err := json.Unmarshal(data, &doc); err != nil {
		panic(err)
	}
	data, err = os.ReadFile(filepath.Join(dir, "expected.json"))
	if err != nil {
		panic(err)
	}
	if err := json.Unmarshal(data, &exp); err != nil {
		panic(err)
	}
	if doc.SchemaVersion != exp.SchemaVersion || doc.Status != exp.Status || doc.Reason != exp.Reason {
		fmt.Fprintln(os.Stderr, "header mismatch")
		os.Exit(1)
	}
	if len(doc.Query.Runtimes) != 2 {
		fmt.Fprintln(os.Stderr, "query runtimes mismatch")
		os.Exit(1)
	}
	if len(doc.Accepted) != len(exp.Accepted) || len(doc.Rejected) != len(exp.Rejected) {
		fmt.Fprintln(os.Stderr, "row arrays mismatch")
		os.Exit(1)
	}
	for i := range exp.Accepted {
		if doc.Accepted[i] != exp.Accepted[i] {
			fmt.Fprintln(os.Stderr, "accepted mismatch")
			os.Exit(1)
		}
	}
	for i := range exp.Rejected {
		if doc.Rejected[i] != exp.Rejected[i] {
			fmt.Fprintln(os.Stderr, "rejected mismatch")
			os.Exit(1)
		}
	}
	if len(doc.Candidates) != exp.CandidateCount {
		fmt.Fprintln(os.Stderr, "candidate count mismatch")
		os.Exit(1)
	}
	if len(doc.Candidates[0].Constraints) != len(exp.ConstraintStatuses) {
		fmt.Fprintln(os.Stderr, "constraint count mismatch")
		os.Exit(1)
	}
	for i := range exp.ConstraintStatuses {
		if doc.Candidates[0].Constraints[i].Status != exp.ConstraintStatuses[i] {
			fmt.Fprintln(os.Stderr, "constraint mismatch")
			os.Exit(1)
		}
	}
	if doc.Candidates[0].Source.URL != exp.SourceURL {
		fmt.Fprintln(os.Stderr, "source mismatch")
		os.Exit(1)
	}
	fmt.Println("ok database-driver-compatibility go")
}
